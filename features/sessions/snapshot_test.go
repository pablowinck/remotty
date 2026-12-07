package sessions

import (
	"path/filepath"
	"reflect"
	"strconv"
	"strings"
	"testing"
	"time"
)

func snapRestorer(t *testing.T, tm Tmux, home string) *Restorer {
	t.Helper()
	r := NewRestorer(tm, home, "echo reaberto --dangerously-skip-permissions", filepath.Join(t.TempDir(), "tabs.json"))
	r.SnapshotsFile = filepath.Join(t.TempDir(), "snapshots.json")
	return r
}

func tick(t *testing.T, r *Restorer, at time.Time) []Snapshot {
	t.Helper()
	if err := r.Snapshot(at); err != nil {
		t.Fatal(err)
	}
	return r.loadSnapshots()
}

// The newest point follows the layout for 30 min, then freezes; a tmux that
// came back (empty, after a crash) never overwrites the last good layout.
func TestSnapshotFreezesEveryHalfHourAndAcrossACrash(t *testing.T) {
	tm := newTestTmux(t)
	r := snapRestorer(t, tm, fakeClaude(t, t.TempDir()))
	t0 := time.Now()
	id, _ := tm.Create("primeira")

	first := tick(t, r, t0)
	tm.Rename(id, "renomeada")
	if got := tick(t, r, t0.Add(10*time.Minute)); len(got) != 1 || got[0].ID != first[0].ID || got[0].Tabs[1].Name != "renomeada" {
		t.Fatalf("within 30 min the live point must follow the layout: %+v", got)
	}
	tm.Rename(id, "terceira")
	got := tick(t, r, t0.Add(31*time.Minute))
	if len(got) != 2 || got[1].Tabs[1].Name != "renomeada" || got[0].Tabs[1].Name != "terceira" {
		t.Fatalf("after 30 min a change must start a new point: %+v", got)
	}
	if got := tick(t, r, t0.Add(32*time.Minute)); len(got) != 2 {
		t.Fatalf("an unchanged layout must not pile up points: %d", len(got))
	}

	// The crash comes 4 min into the live point's life: only the session tells it apart.
	tm.run("kill-server")
	tm.Ensure()
	got = tick(t, r, t0.Add(35*time.Minute))
	if len(got) != 3 || got[1].Tabs[1].Name != "terceira" || len(got[0].Tabs) != 1 {
		t.Fatalf("a new tmux must not overwrite the layout before the crash: %+v", got)
	}
}

// A point brings back what is missing, as it was: folders (empty and nested,
// in order), a shell pinned in its folder and directory, claude with its flags.
// What is open stays as it is and is not opened twice.
func TestRestorePointReopensOnlyWhatIsMissing(t *testing.T) {
	tm := newTestTmux(t)
	work, _ := filepath.EvalSymlinks(t.TempDir())
	logs, _ := filepath.EvalSymlinks(t.TempDir())
	home := fakeClaude(t, work, idA, idB)
	t.Setenv("SHELL", "/bin/sh")
	api := "proj" + folderSep + "api"
	tm.AddFolder("proj")
	tm.EnsureFolder(api)
	tm.AddFolder("vazia")
	shell, _ := tm.CreateAt("logs", logs)
	tm.SetFolder(shell, api)
	tm.SetPinned(shell, true)
	kept, _ := tm.Create("aberta")
	tm.SetFolder(kept, "proj")
	// The "claude": a process whose argv holds flags, a --resume and a prompt.
	out, _ := tm.run("new-window", "-d", "-P", "-F", "#{window_id}\t#{pane_pid}", "-t", "=main:", "-n", "deploy",
		"bash", "-c", "sleep 60; :", "claude", "--model", "opus", "--resume", idB, "um prompt")
	agent, pid, _ := strings.Cut(strings.TrimSpace(out), "\t")
	tm.SetFolder(agent, "proj")
	register(t, home, "1", pid, idA)
	// A second agent that keeps running: the point must not count it as missing.
	out, _ = tm.run("new-window", "-d", "-P", "-F", "#{pane_pid}", "-t", "=main:", "-n", "viva", "sleep 60")
	register(t, home, "2", strings.TrimSpace(out), idB)

	r := snapRestorer(t, tm, home)
	t0 := time.Now()
	before := tick(t, r, t0)
	if tab := before[0].Tabs[3]; tab.Conv != idA || !reflect.DeepEqual(tab.Flags, []string{"--model", "opus"}) {
		t.Fatalf("the agent's tab was noted as %+v", tab)
	}
	tm.Close(shell)
	tm.Close(agent)
	tm.DeleteFolder("vazia")
	tm.DeleteFolder(api)
	tick(t, r, t0.Add(31*time.Minute)) // the layout before freezes

	points, err := r.Points()
	if err != nil || len(points) != 1 || points[0].ID != before[0].ID || points[0].Missing != 2 {
		t.Fatalf("points = %+v (%v)", points, err)
	}
	opened, err := r.RestorePoint(points[0].ID, []int{0, 1, 2, 3, 4})
	if err != nil || !reflect.DeepEqual(opened, []string{"logs", "deploy"}) {
		t.Fatalf("opened %q (%v)", opened, err)
	}
	if folders, _ := tm.Folders(); !reflect.DeepEqual(folders, []string{"proj", api, "vazia"}) {
		t.Fatalf("folders rebuilt as %q", folders)
	}
	w := findWindow(t, tm, "logs")
	if got := settled(tm, w, "#{"+folderOption+"}|#{"+pinnedOption+"}|#{pane_current_path}", api+"|1|"+logs); got != api+"|1|"+logs {
		t.Fatalf("shell came back as %q", got)
	}
	w = findWindow(t, tm, "deploy")
	var screen string
	for i := 0; i < 50 && !strings.Contains(screen, "reaberto"); i++ {
		time.Sleep(50 * time.Millisecond)
		screen, _ = tm.run("capture-pane", "-p", "-J", "-t", w) // -J: the line is wider than the pane
	}
	// echo turns the command line into its output: only execution prints this line.
	if !strings.Contains(screen, "reaberto --dangerously-skip-permissions "+idA+" --model opus\n") {
		t.Fatalf("the agent did not run with its flags:\n%s", screen)
	}
	if got := settled(tm, w, "#{"+folderOption+"}|#{pane_current_path}", "proj|"+work); got != "proj|"+work {
		t.Fatalf("agent came back as %q", got)
	}
	windows, _ := tm.List()
	if names := windowNames(windows); strings.Count(names, "aberta") != 1 || strings.Count(names, "viva") != 1 || len(windows) != 5 {
		t.Fatalf("what was open must stay once: %s", names)
	}
	if again, _ := r.RestorePoint(points[0].ID, []int{0, 1, 2, 3}); len(again) != 0 {
		t.Fatalf("a second tap reopened %q", again)
	}
}

// The When menu lists one point per distinct thing to reopen, newest first, at
// most listedPoints: half-hourly points with the same missing tabs were a wall.
func TestPointsHideRepeatsAndKeepTen(t *testing.T) {
	tm := newTestTmux(t)
	r := snapRestorer(t, tm, fakeClaude(t, t.TempDir()))
	var points []Snapshot
	add := func(name string, folders ...string) {
		id := int64(1000 - len(points))
		points = append(points, Snapshot{ID: id, Taken: time.Unix(id, 0), Session: "before-the-crash", Folders: folders, Tabs: []SnapTab{{Name: name}}})
	}
	add("a")
	add("a")
	add("a", "pasta") // same tab, but a folder gone too: reopening it does more
	for i := 0; i < 12; i++ {
		add(strconv.Itoa(i))
		add(strconv.Itoa(i))
	}
	if err := writeFileAtomic(r.SnapshotsFile, points); err != nil {
		t.Fatal(err)
	}
	got, err := r.Points()
	if err != nil {
		t.Fatal(err)
	}
	var ids []int64
	for _, p := range got {
		ids = append(ids, p.ID)
	}
	want := []int64{1000, 998, 997, 995, 993, 991, 989, 987, 985, 983}
	if !reflect.DeepEqual(ids, want) {
		t.Fatalf("listed %v, want %v", ids, want)
	}
}

// settled reads format until it says want or a second passes: right after
// new-window the pane's process may not have changed directory yet.
func settled(tm Tmux, w, format, want string) string {
	var got string
	for i := 0; i < 20 && got != want; i++ {
		out, _ := tm.run("display-message", "-p", "-t", w, format)
		got = strings.TrimSpace(out)
		time.Sleep(50 * time.Millisecond)
	}
	return got
}

func windowNames(windows []Window) string {
	var names []string
	for _, w := range windows {
		names = append(names, w.Name)
	}
	return strings.Join(names, ",")
}

// Only flags that set up the agent come back: a prompt or --resume would act again.
func TestClaudeFlagsKeepsOnlySetupFlags(t *testing.T) {
	got := claudeFlags([]string{"claude", "--dangerously-skip-permissions", "--model=opus", "--resume", idA, "-p", "faz deploy", "--add-dir", "/x", "--continue"})
	want := []string{"--dangerously-skip-permissions", "--model=opus", "--add-dir", "/x"}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("claudeFlags = %q, want %q", got, want)
	}
	r := &Restorer{Claude: Claude{Command: "claude --dangerously-skip-permissions --resume"}}
	if got := r.extraFlags([]string{"--dangerously-skip-permissions", "--model", "opus", "x; rm -rf ~"}); !reflect.DeepEqual(got, []string{"--model", "opus"}) {
		t.Fatalf("extraFlags = %q", got)
	}
}
