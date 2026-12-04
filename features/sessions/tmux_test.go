package sessions

import (
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"
)

// newTestTmux runs against a private tmux server so it never touches the user's sessions.
// Not t.TempDir(): it embeds the test name, and under macOS's long $TMPDIR the
// socket path passes the 104-byte limit of a unix socket ("File name too long").
func newTestTmux(t *testing.T) Tmux {
	t.Helper()
	dir, err := os.MkdirTemp("", "rt")
	if err != nil {
		t.Fatal(err)
	}
	tm := Tmux{Socket: filepath.Join(dir, "tmux.sock"), Session: "main"}
	t.Cleanup(func() {
		exec.Command("tmux", "-S", tm.Socket, "kill-server").Run()
		os.RemoveAll(dir)
	})
	if err := tm.Ensure(); err != nil {
		t.Fatalf("ensure: %v", err)
	}
	return tm
}

func TestEnsureIsIdempotent(t *testing.T) {
	tm := newTestTmux(t)
	if err := tm.Ensure(); err != nil {
		t.Fatalf("second ensure: %v", err)
	}
	w, err := tm.List()
	if err != nil || len(w) != 1 {
		t.Fatalf("want 1 window after two ensures, got %d (%v)", len(w), err)
	}
}

func TestCreateRenameClose(t *testing.T) {
	tm := newTestTmux(t)
	id, err := tm.Create("agente-1")
	if err != nil {
		t.Fatalf("create: %v", err)
	}
	if !windowIDPattern.MatchString(id) {
		t.Fatalf("create returned %q, not a window id", id)
	}
	if err := tm.Rename(id, "revisor"); err != nil {
		t.Fatalf("rename: %v", err)
	}
	if name := nameOf(t, tm, id); name != "revisor" {
		t.Fatalf("after rename got name %q", name)
	}
	if err := tm.Close(id); err != nil {
		t.Fatalf("close: %v", err)
	}
	if name := nameOf(t, tm, id); name != "" {
		t.Fatalf("window %s still listed after close", id)
	}
}

// tmux expands formats in a window's name and starting directory: "#h" is the
// host name, "#{...}" vanishes. A name or path with a "#" must stay as typed.
func TestNamesAndDirsWithAHashStayAsTyped(t *testing.T) {
	tm := newTestTmux(t)
	dir, _ := filepath.EvalSymlinks(t.TempDir()) // macOS: /var is a link to /private/var
	dir = filepath.Join(dir, "C#hdir")
	os.Mkdir(dir, 0o700)
	id, err := tm.CreateAt("#hotfix", dir)
	if err != nil {
		t.Fatal(err)
	}
	if name := nameOf(t, tm, id); name != "#hotfix" {
		t.Errorf("created as %q, want #hotfix", name)
	}
	if got, _ := tm.run("display-message", "-p", "-t", id, "#{pane_start_path}"); strings.TrimSpace(got) != dir {
		t.Errorf("started in %q, want %q", strings.TrimSpace(got), dir)
	}
	if err := tm.Rename(id, "ticket #{42} #S"); err != nil {
		t.Fatal(err)
	}
	if name := nameOf(t, tm, id); name != "ticket #{42} #S" {
		t.Errorf("renamed to %q, want it as typed", name)
	}
}

func nameOf(t *testing.T, tm Tmux, id string) string {
	t.Helper()
	windows, err := tm.List()
	if err != nil {
		t.Fatalf("list: %v", err)
	}
	for _, w := range windows {
		if w.ID == id {
			return w.Name
		}
	}
	return ""
}

// Ids reach tmux as -t targets, so anything but "@N" could address another
// session or inject a tmux command separator.
func TestRejectsBadWindowIDs(t *testing.T) {
	tm := Tmux{Socket: "unused", Session: "main"}
	for _, id := range []string{"", "main", "@", "@1;kill-server", "=main:0", "@1 ", "%1"} {
		if err := tm.Close(id); err != ErrBadWindowID {
			t.Errorf("Close(%q) = %v, want ErrBadWindowID", id, err)
		}
		if _, err := tm.AttachCommand(id); err != ErrBadWindowID {
			t.Errorf("AttachCommand(%q) = %v, want ErrBadWindowID", id, err)
		}
	}
}

func TestRejectsBadNames(t *testing.T) {
	tm := newTestTmux(t) // the legitimate name below really creates a window
	for _, name := range []string{"esc\x1b[31m", "nl\n", strings.Repeat("x", 65)} {
		if _, err := tm.Create(name); err != ErrBadName {
			t.Errorf("Create(%q) = %v, want ErrBadName", name, err)
		}
	}
	if _, err := tm.Create("nome com espaço e acento ç"); err == ErrBadName {
		t.Error("rejected a legitimate name")
	}
}

func TestParseWindows(t *testing.T) {
	// tmux escapes a tab in window_name; one in the folder option arrives raw.
	out := "@1\t1\t1\t0\t0\t1\t\t\t\tbash\t\n@7\t2\t0\t1\t1\t1\t1\t1733300000\task\tnome\\tcom tab\tbill\ting\n"
	got := parseWindows(out)
	if len(got) != 2 {
		t.Fatalf("want 2 windows, got %d", len(got))
	}
	if !got[0].Active || got[0].Bell || got[0].Name != "bash" || got[0].Folder != "" || got[0].Pinned || got[0].Seen != 0 || got[0].Attention != "" {
		t.Errorf("window 1 flags wrong: %+v", got[0])
	}
	if got[1].ID != "@7" || !got[1].Bell || !got[1].Silence || got[1].Name != `nome\tcom tab` || got[1].Folder != "bill\ting" || !got[1].Pinned || got[1].Seen != 1733300000 || got[1].Attention != "ask" {
		t.Errorf("window 2 parsed wrong: %+v", got[1])
	}
}

// A tab reconnecting to a window that died must not land in another window:
// its keystrokes would reach a different agent.
func TestAttachToMissingWindowIsRefused(t *testing.T) {
	tm := newTestTmux(t)
	if _, err := tm.AttachCommand("@999"); err != ErrNoWindow {
		t.Fatalf("AttachCommand(missing) = %v, want ErrNoWindow", err)
	}
	windows, _ := tm.List()
	if _, err := tm.AttachCommand(windows[0].ID); err != nil {
		t.Fatalf("anchor: attaching to a live window failed: %v", err)
	}
}

// "Recent first" sorts by the last attach: only the window opened is stamped.
func TestAttachStampsSeen(t *testing.T) {
	tm := newTestTmux(t)
	other, err := tm.Create("other")
	if err != nil {
		t.Fatal(err)
	}
	windows, _ := tm.List()
	opened := windows[0].ID
	before := time.Now().UnixMilli()
	if _, err := tm.AttachCommand(opened); err != nil {
		t.Fatal(err)
	}
	windows, _ = tm.List()
	for _, w := range windows {
		if w.ID == opened && w.Seen < before {
			t.Errorf("opened window seen = %d, want >= %d", w.Seen, before)
		}
		if w.ID == other && w.Seen != 0 {
			t.Errorf("window never opened has seen = %d, want 0", w.Seen)
		}
	}
}

// Every attach is a browser tab (re)connecting, so the hyperlinks
// feature must be added once, not once per reconnect.
func TestAttachAddsHyperlinksOnce(t *testing.T) {
	tm := newTestTmux(t)
	windows, _ := tm.List()
	for i := 0; i < 3; i++ {
		if _, err := tm.AttachCommand(windows[0].ID); err != nil {
			t.Fatal(err)
		}
	}
	out, _ := tm.run("show-options", "-s", "terminal-features")
	if n := strings.Count(out, "xterm*:hyperlinks"); n != 1 {
		t.Fatalf("hyperlinks listed %d times, want 1:\n%s", n, out)
	}
}

// The session can vanish under a running server (kill-server over ssh, the last
// window exiting). The API must bring it back instead of failing forever.
func TestListAndCreateRecoverAfterTheSessionDies(t *testing.T) {
	tm := newTestTmux(t)
	exec.Command("tmux", "-S", tm.Socket, "kill-server").Run()
	if _, err := tm.List(); err != nil {
		t.Fatalf("List after kill-server: %v", err)
	}
	exec.Command("tmux", "-S", tm.Socket, "kill-server").Run()
	if _, err := tm.Create("depois"); err != nil {
		t.Fatalf("Create after kill-server: %v", err)
	}
}

func TestRejectsNamesTmuxWouldMisread(t *testing.T) {
	tm := newTestTmux(t)
	for _, name := range []string{"-f", "--help", "fim;", `fim\;`} {
		if _, err := tm.Create(name); err != ErrBadName {
			t.Errorf("Create(%q) = %v, want ErrBadName", name, err)
		}
	}
	if _, err := tm.Create("a-b;c"); err != nil {
		t.Errorf("anchor: an inner dash or semicolon is fine: %v", err)
	}
}

func TestMovePutsAWindowBeforeOrAfterAnotherAndRenumbers(t *testing.T) {
	tm := newTestTmux(t)
	for _, n := range []string{"b", "c", "d"} {
		if _, err := tm.Create(n); err != nil {
			t.Fatal(err)
		}
	}
	tm.Rename(mustList(t, tm)[0].ID, "a")
	id := func(name string) string {
		for _, w := range mustList(t, tm) {
			if w.Name == name {
				return w.ID
			}
		}
		t.Fatalf("no window %q", name)
		return ""
	}
	// Names in index order, with indexes relative to the first: the base index
	// comes from the user's tmux.conf, the gaps would come from Move.
	order := func() string {
		var s []string
		list := mustList(t, tm)
		for _, w := range list {
			s = append(s, strconv.Itoa(w.Index-list[0].Index)+w.Name)
		}
		return strings.Join(s, " ")
	}
	if err := tm.Move(id("a"), id("d"), true); err != nil { // first to last
		t.Fatal(err)
	}
	if got := order(); got != "0b 1c 2d 3a" {
		t.Fatalf("after moving a after d: %q, want %q", got, "0b 1c 2d 3a")
	}
	if err := tm.Move(id("c"), id("b"), false); err != nil { // row 2 to row 1
		t.Fatal(err)
	}
	if got := order(); got != "0c 1b 2d 3a" {
		t.Fatalf("after moving c before b: %q, want %q", got, "0c 1b 2d 3a")
	}
	for _, bad := range [][2]string{{"@1;kill-server", id("a")}, {id("a"), "main"}} {
		if err := tm.Move(bad[0], bad[1], true); err != ErrBadWindowID {
			t.Errorf("Move(%q, %q) = %v, want ErrBadWindowID", bad[0], bad[1], err)
		}
	}
	if err := tm.Move(id("a"), "@999", true); err != ErrNoWindow {
		t.Errorf("Move to a missing window = %v, want ErrNoWindow", err)
	}
}

func mustList(t *testing.T, tm Tmux) []Window {
	t.Helper()
	w, err := tm.List()
	if err != nil {
		t.Fatal(err)
	}
	return w
}

// /tmp is wiped at boot, and with -S tmux does not create the socket's
// directory: the default /tmp/tmux-UID/default is then unusable until
// something makes the directory. After a reboot that was every agent gone
// and no way to create a new one from the page.
func TestNewWindowsStartInHome(t *testing.T) {
	home, _ := filepath.EvalSymlinks(t.TempDir())
	t.Setenv("HOME", home)
	tm := newTestTmux(t)
	id, err := tm.Create("em-casa")
	if err != nil {
		t.Fatal(err)
	}
	// On Linux the path is read from /proc: the parent's until the shell is up.
	waitFor(t, "the new window to start in HOME", func() bool {
		out, _ := tm.run("display-message", "-p", "-t", id, "#{pane_current_path}")
		return strings.TrimSpace(out) == home
	})
}

func TestEnsureCreatesTheSocketDirectory(t *testing.T) {
	// A short base, like newTestTmux: t.TempDir() under macOS's long $TMPDIR
	// pushes the socket past the 104-byte limit ("File name too long").
	base, err := os.MkdirTemp("", "rt")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { os.RemoveAll(base) })
	dir := filepath.Join(base, "tmux-1000") // does not exist yet
	tm := Tmux{Socket: filepath.Join(dir, "default"), Session: "main"}
	t.Cleanup(func() { exec.Command("tmux", "-S", tm.Socket, "kill-server").Run() })
	if _, err := tm.Create("depois-do-boot"); err != nil {
		t.Fatalf("Create with a missing socket directory: %v", err)
	}
	st, err := os.Stat(dir)
	if err != nil || st.Mode().Perm() != 0o700 {
		t.Fatalf("socket dir %v (%v), want 0700: tmux refuses a directory others can read", st, err)
	}
}

func TestFolders(t *testing.T) {
	tm := newTestTmux(t)
	id, _ := tm.Create("api")
	if err := tm.SetFolder(id, "billing"); err != ErrNoFolder {
		t.Fatalf("move to a missing folder: want ErrNoFolder, got %v", err)
	}
	// A name tmux would otherwise read as a format or a separator stays literal.
	for _, f := range []string{"billing", "#{window_id} x", "billing"} {
		if err := tm.AddFolder(f); err != nil {
			t.Fatalf("add %q: %v", f, err)
		}
	}
	if err := tm.AddFolder("-x"); err != ErrBadName {
		t.Fatalf("add -x: want ErrBadName, got %v", err)
	}
	folders, _ := tm.Folders()
	if strings.Join(folders, "|") != "billing|#{window_id} x" {
		t.Fatalf("folders = %q", folders)
	}
	if err := tm.SetFolder(id, "#{window_id} x"); err != nil {
		t.Fatalf("set folder: %v", err)
	}
	if f := folderOf(t, tm, id); f != "#{window_id} x" {
		t.Fatalf("folder after set = %q", f)
	}
	if err := tm.SetFolder(id, ""); err != nil || folderOf(t, tm, id) != "" {
		t.Fatalf("clear folder: %v, still %q", err, folderOf(t, tm, id))
	}
	if err := tm.SetFolder("@999", "billing"); err != ErrNoWindow {
		t.Fatalf("missing window: want ErrNoWindow, got %v", err)
	}
}

func TestPinned(t *testing.T) {
	tm := newTestTmux(t)
	id, _ := tm.Create("api")
	tm.AddFolder("billing")
	tm.SetFolder(id, "billing")
	pinned := func() Window {
		list, _ := tm.List()
		for _, w := range list {
			if w.ID == id {
				return w
			}
		}
		t.Fatalf("window %s not listed", id)
		return Window{}
	}
	if pinned().Pinned {
		t.Fatal("a new window starts pinned")
	}
	if err := tm.SetPinned(id, true); err != nil || !pinned().Pinned || pinned().Folder != "billing" {
		t.Fatalf("pin: %v, got %+v", err, pinned())
	}
	if err := tm.SetPinned(id, false); err != nil || pinned().Pinned || pinned().Folder != "billing" {
		t.Fatalf("unpin: %v, got %+v", err, pinned())
	}
	if err := tm.SetPinned("x", true); err != ErrBadWindowID {
		t.Fatalf("bad id: want ErrBadWindowID, got %v", err)
	}
	if err := tm.SetPinned("@999", true); err != ErrNoWindow {
		t.Fatalf("missing window: want ErrNoWindow, got %v", err)
	}
}

// validName keeps a tab out of new folders, but one already in tmux must still work.
func TestAFolderWithATabInItsNameHoldsItsWindows(t *testing.T) {
	tm := newTestTmux(t)
	id, _ := tm.Create("seo")
	if _, err := tm.run("set-option", "-t", tm.sessionTarget(), foldersOption, "jobs\tmovvia"); err != nil {
		t.Fatal(err)
	}
	if err := tm.SetFolder(id, "jobs\tmovvia"); err != nil {
		t.Fatalf("set folder: %v", err)
	}
	windows, _ := tm.List()
	for _, w := range windows {
		if w.ID == id && (w.Folder != "jobs\tmovvia" || w.Name != "seo") {
			t.Fatalf("listed as folder %q, name %q", w.Folder, w.Name)
		}
	}
	dup, err := tm.Duplicate(id)
	if err != nil || folderOf(t, tm, dup) != "jobs\tmovvia" {
		t.Fatalf("duplicate: %v, folder %q", err, folderOf(t, tm, dup))
	}
}

func folderOf(t *testing.T, tm Tmux, id string) string {
	t.Helper()
	windows, _ := tm.List()
	for _, w := range windows {
		if w.ID == id {
			return w.Folder
		}
	}
	t.Fatalf("window %s not listed", id)
	return ""
}

func TestRenameDeleteMoveFolder(t *testing.T) {
	tm := newTestTmux(t)
	id, _ := tm.Create("api")
	for _, f := range []string{"a", "b", "c"} {
		tm.AddFolder(f)
	}
	tm.SetFolder(id, "b")

	if err := tm.RenameFolder("b", "a"); err != ErrBadName {
		t.Fatalf("rename onto an existing folder: want ErrBadName, got %v", err)
	}
	if err := tm.RenameFolder("b", "billing"); err != nil {
		t.Fatalf("rename: %v", err)
	}
	if f := folderOf(t, tm, id); f != "billing" {
		t.Fatalf("window did not follow the rename: %q", f)
	}
	if err := tm.MoveFolder("c", "a", false); err != nil {
		t.Fatalf("move: %v", err)
	}
	if folders, _ := tm.Folders(); strings.Join(folders, "|") != "c|a|billing" {
		t.Fatalf("after move before a: %q", folders)
	}
	if err := tm.MoveFolder("c", "billing", true); err != nil {
		t.Fatalf("move after: %v", err)
	}
	if folders, _ := tm.Folders(); strings.Join(folders, "|") != "a|billing|c" {
		t.Fatalf("after move after billing: %q", folders)
	}
	if err := tm.DeleteFolder("billing"); err != nil {
		t.Fatalf("delete: %v", err)
	}
	if folders, _ := tm.Folders(); strings.Join(folders, "|") != "a|c" {
		t.Fatalf("after delete: %q", folders)
	}
	if f := folderOf(t, tm, id); f != "" {
		t.Fatalf("window still tagged with deleted folder: %q", f)
	}
	if nameOf(t, tm, id) != "api" {
		t.Fatal("deleting a folder closed its window")
	}
	if err := tm.DeleteFolder("billing"); err != ErrNoFolder {
		t.Fatalf("delete missing: want ErrNoFolder, got %v", err)
	}
}

func TestNestedFolders(t *testing.T) {
	tm := newTestTmux(t)
	id, _ := tm.Create("seo")
	for _, f := range []string{"jobs", "movvia", "lpr"} {
		tm.AddFolder(f)
	}
	list := func() string { f, _ := tm.Folders(); return strings.ReplaceAll(strings.Join(f, "|"), folderSep, "/") }
	if err := tm.NestFolder("movvia", "jobs"); err != nil {
		t.Fatalf("nest: %v", err)
	}
	inner := "jobs" + folderSep + "movvia"
	if err := tm.SetFolder(id, inner); err != nil {
		t.Fatalf("set into nested: %v", err)
	}
	if got := list(); got != "jobs|jobs/movvia|lpr" {
		t.Fatalf("after nest: %q", got)
	}
	// A folder cannot go inside itself or its own folder.
	if err := tm.NestFolder("jobs", inner); err != ErrBadName {
		t.Fatalf("nest into own child: want ErrBadName, got %v", err)
	}
	// Moving the parent carries the child and its window along.
	if err := tm.NestFolder("jobs", "lpr"); err != nil {
		t.Fatalf("nest parent: %v", err)
	}
	if got := list(); got != "lpr|lpr/jobs|lpr/jobs/movvia" {
		t.Fatalf("after nesting the parent: %q", got)
	}
	if f := folderOf(t, tm, id); f != "lpr"+folderSep+"jobs"+folderSep+"movvia" {
		t.Fatalf("window did not follow: %q", f)
	}
	if err := tm.RenameFolder("lpr"+folderSep+"jobs", "trabalhos"); err != nil {
		t.Fatalf("rename: %v", err)
	}
	if got := list(); got != "lpr|lpr/trabalhos|lpr/trabalhos/movvia" {
		t.Fatalf("after rename: %q", got)
	}
	// Dropped beside a top-level folder, a nested one comes out to the top.
	tm.AddFolder("z")
	if err := tm.MoveFolder("lpr"+folderSep+"trabalhos", "z", false); err != nil {
		t.Fatalf("move out: %v", err)
	}
	if got := list(); got != "lpr|trabalhos|trabalhos/movvia|z" {
		t.Fatalf("after moving out: %q", got)
	}
	// Deleting a folder drops its subfolders; their windows land in its parent.
	if err := tm.DeleteFolder("trabalhos"); err != nil {
		t.Fatalf("delete: %v", err)
	}
	if got := list(); got != "lpr|z" {
		t.Fatalf("after delete: %q", got)
	}
	if f := folderOf(t, tm, id); f != "" {
		t.Fatalf("window should be loose, in %q", f)
	}
}
