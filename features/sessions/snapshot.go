package sessions

import (
	"cmp"
	"encoding/json"
	"errors"
	"os"
	"slices"
	"strconv"
	"strings"
	"time"
)

// Restore reaches back a day and only knows Claude Code conversations. After
// three days off, the user wants the whole layout back: folders (empty ones
// too), names, pins, plain shells in their directories, claude with its flags.
// So every SnapshotEvery the layout freezes into a point kept on disk, and
// RestorePoint reopens whatever of a point is not open now.

// Snapshot is the layout at Taken. The newest point is live: it follows the
// layout until SnapshotEvery after its birth (ID), then freezes.
type Snapshot struct {
	ID      int64     `json:"id"`                // unix time of its first write; the browser names a point by it
	Taken   time.Time `json:"taken"`             // its last write: the layout as it was then
	Session string    `json:"session"`           // tmux server pid and session creation: a reboot or kill-server changes it
	Folders []string  `json:"folders,omitempty"` // in order, empty folders too
	Tabs    []SnapTab `json:"tabs,omitempty"`    // in window order
}

// SnapTab is one window of a snapshot.
type SnapTab struct {
	Name   string   `json:"name,omitempty"` // "" when tmux named it after its command
	Folder string   `json:"folder,omitempty"`
	Pinned bool     `json:"pinned,omitempty"`
	Dir    string   `json:"dir,omitempty"`
	Conv   string   `json:"conv,omitempty"`  // the Claude Code conversation running in it
	Flags  []string `json:"flags,omitempty"` // claude's own flags, through claudeFlags
}

// SnapPoint is a frozen snapshot as the picker lists it.
type SnapPoint struct {
	ID      int64     `json:"id"`
	Taken   time.Time `json:"taken"`
	Tabs    int       `json:"tabs"`
	Missing int       `json:"missing"` // tabs not open now
}

// SnapRow is one tab of a point that is not open now and can come back.
type SnapRow struct {
	Index  int    `json:"index"`
	Name   string `json:"name"`
	Folder string `json:"folder"`
	Dir    string `json:"dir"`
	Claude bool   `json:"claude"`
}

var ErrNoSnapshot = errors.New("no such snapshot")

const (
	SnapshotEvery = 30 * time.Minute
	// shortcut: a cap by count is 7 days of uptime; time off spends none. Prune by age if the file grows.
	keepSnapshots = 336
)

// keptFlags are the claude flags a reopened conversation keeps, and whether
// each takes a value. Never a positional (a prompt would be sent again), nor
// --resume, --continue, --print or --session-id.
var keptFlags = map[string]bool{"--dangerously-skip-permissions": false, "--model": true, "--permission-mode": true, "--add-dir": true}

func claudeFlags(argv []string) []string {
	var kept []string
	for i := 1; i < len(argv); i++ {
		name, _, inline := strings.Cut(argv[i], "=")
		takesValue, ok := keptFlags[name]
		if !ok {
			continue
		}
		kept = append(kept, argv[i])
		if takesValue && !inline && i+1 < len(argv) {
			i++
			kept = append(kept, argv[i])
		}
	}
	return kept
}

// Snapshot notes the layout now. It rewrites the live point while the layout
// is the same tmux session and the point is younger than SnapshotEvery, else
// starts a new one: right after a crash tmux comes back empty, and that must
// not overwrite the last good layout.
func (r *Restorer) Snapshot(now time.Time) error {
	if r.SnapshotsFile == "" {
		return nil
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	cur, err := r.layout()
	if err != nil {
		return err
	}
	points := r.loadSnapshots()
	if len(points) > 0 && points[0].Session == cur.Session {
		same := sameLayout(points[0], cur)
		if same && now.Sub(points[0].Taken) < 5*time.Minute {
			return nil // the file is megabytes: no rewrite every 30 s just to move Taken
		}
		if same || now.Sub(time.Unix(points[0].ID, 0)) < SnapshotEvery { // same layout: one point, not one per 30 min
			cur.ID, cur.Taken = points[0].ID, now
			points[0] = cur
			return writeFileAtomic(r.SnapshotsFile, points)
		}
	}
	cur.ID, cur.Taken = now.Unix(), now
	if len(points) > 0 && points[0].ID >= cur.ID {
		cur.ID = points[0].ID + 1 // two points in one second must not share an id
	}
	points = append([]Snapshot{cur}, points...)
	return writeFileAtomic(r.SnapshotsFile, points[:min(len(points), keepSnapshots)])
}

func sameLayout(a, b Snapshot) bool {
	ja, _ := json.Marshal(Snapshot{Session: a.Session, Folders: a.Folders, Tabs: a.Tabs})
	jb, _ := json.Marshal(Snapshot{Session: b.Session, Folders: b.Folders, Tabs: b.Tabs})
	return string(ja) == string(jb)
}

func (r *Restorer) loadSnapshots() []Snapshot {
	var points []Snapshot
	if b, err := os.ReadFile(r.SnapshotsFile); err == nil {
		json.Unmarshal(b, &points) // a broken file is as good as none
	}
	return points
}

// layout reads the session's windows (the first pane of each) and the
// conversation running in each.
func (r *Restorer) layout() (Snapshot, error) {
	out, err := r.Tmux.inSession("list-panes", "-s", "-t", "="+r.Tmux.Session, "-F",
		"#{pid}-#{session_created}\t#{window_id}\t#{pane_pid}\t#{automatic-rename}\t#{"+pinnedOption+"}\t#{pane_current_path}\t#{window_name}\t#{"+folderOption+"}") // folder last, see listFormat
	if err != nil {
		return Snapshot{}, err
	}
	var snap Snapshot
	tabOfPane, seen := map[int]int{}, map[string]int{}
	for _, line := range strings.Split(strings.TrimRight(out, "\n"), "\n") {
		f := strings.SplitN(line, "\t", 8)
		if len(f) != 8 {
			continue
		}
		snap.Session = f[0]
		at, ok := seen[f[1]]
		if !ok {
			at, seen[f[1]] = len(snap.Tabs), len(snap.Tabs)
			tab := SnapTab{Folder: f[7], Pinned: f[4] == "1", Dir: f[5]}
			if f[3] == "0" {
				tab.Name = f[6]
			}
			snap.Tabs = append(snap.Tabs, tab)
		}
		if pid, err := strconv.Atoi(f[2]); err == nil {
			tabOfPane[pid] = at
		}
	}
	parents := parentPIDs()
	for id, pid := range r.Claude.running() {
		if at, ok := paneOf(pid, tabOfPane, parents); ok {
			snap.Tabs[at].Conv, snap.Tabs[at].Flags = id, claudeFlags(cmdline(pid))
		}
	}
	snap.Folders, err = r.Tmux.Folders()
	return snap, err
}

// missing lists the tabs of p not open in cur: a conversation no process holds
// (nor reopened moments ago), a shell with no window of its folder and name
// (its directory, when tmux named it) left to match it.
func (r *Restorer) missing(p, cur Snapshot, running map[string]int) []int {
	key := func(t SnapTab) string {
		if t.Name == "" {
			return t.Folder + "\x00\x00" + t.Dir
		}
		return t.Folder + "\x00" + t.Name
	}
	shells := map[string]int{}
	for _, t := range cur.Tabs {
		if t.Conv == "" {
			shells[key(t)]++
		}
	}
	var gone []int
	for i, t := range p.Tabs {
		if t.Conv != "" {
			if _, held := running[t.Conv]; !held && time.Since(r.recent[t.Conv]) >= 2*time.Minute {
				gone = append(gone, i)
			}
			continue
		}
		if shells[key(t)] > 0 {
			shells[key(t)]--
			continue
		}
		gone = append(gone, i)
	}
	return gone
}

// frozen returns the points the picker offers, newest first: all but the live one.
func (r *Restorer) frozen(cur Snapshot) []Snapshot {
	points := r.loadSnapshots()
	if len(points) > 0 && points[0].Session == cur.Session {
		return points[1:]
	}
	return points
}

// listedPoints caps the When menu: it listed every half hour with the same tabs to reopen.
const listedPoints = 10

// Points lists the frozen snapshots with how many of their tabs are not open
// now, newest first, at most listedPoints. A point that would reopen the same
// tabs as a newer one is left out: picking either does the same.
func (r *Restorer) Points() ([]SnapPoint, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	cur, err := r.layout()
	if err != nil {
		return nil, err
	}
	running := r.Claude.running()
	list, seen := []SnapPoint{}, map[string]bool{}
	for _, p := range r.frozen(cur) {
		gone := r.missing(p, cur, running)
		key := missingKey(p, cur, gone)
		if seen[key] {
			continue
		}
		seen[key] = true
		list = append(list, SnapPoint{ID: p.ID, Taken: p.Taken, Tabs: len(p.Tabs), Missing: len(gone)})
		if len(list) == listedPoints {
			break
		}
	}
	return list, nil
}

// missingKey names what reopening p would bring back: its missing tabs and
// folders, as they were.
func missingKey(p, cur Snapshot, gone []int) string {
	var back Snapshot
	for _, at := range gone {
		back.Tabs = append(back.Tabs, p.Tabs[at])
	}
	for _, f := range p.Folders {
		if !slices.Contains(cur.Folders, f) {
			back.Folders = append(back.Folders, f)
		}
	}
	b, _ := json.Marshal(back)
	return string(b)
}

func (r *Restorer) point(id int64) (Snapshot, Snapshot, map[string]int, error) {
	cur, err := r.layout()
	if err != nil {
		return Snapshot{}, Snapshot{}, nil, err
	}
	for _, p := range r.frozen(cur) {
		if p.ID == id {
			return p, cur, r.Claude.running(), nil
		}
	}
	return Snapshot{}, Snapshot{}, nil, ErrNoSnapshot
}

// Point lists the tabs of snapshot id that are not open now and can come back:
// a conversation whose transcript or directory is gone cannot.
func (r *Restorer) Point(id int64) ([]SnapRow, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	p, cur, running, err := r.point(id)
	if err != nil {
		return nil, err
	}
	rows := []SnapRow{}
	for _, i := range r.missing(p, cur, running) {
		t := p.Tabs[i]
		row := SnapRow{Index: i, Name: t.Name, Folder: t.Folder, Dir: t.Dir}
		if t.Conv != "" {
			c, ok := r.Claude.find(t.Conv, running)
			if !ok {
				continue
			}
			row.Claude, row.Dir = true, c.Dir
			if row.Name == "" {
				row.Name = windowName(c)
			}
		}
		rows = append(rows, row)
	}
	return rows, nil
}

// RestorePoint brings back the folders of snapshot id and, of the tabs picked,
// those still not open, in the snapshot's order after the windows open now:
// a conversation through Command with its flags, a shell in its directory.
// The browser names only the point and indexes; every path, name and id comes
// from the file and is checked again here.
func (r *Restorer) RestorePoint(id int64, picked []int) ([]string, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	p, cur, running, err := r.point(id)
	if err != nil {
		return nil, err
	}
	gone := r.missing(p, cur, running)
	opened := []string{}
	for _, f := range p.Folders {
		r.Tmux.EnsureFolder(f) // a bad name stays out; its windows land outside any folder
	}
	for _, i := range gone {
		if !slices.Contains(picked, i) {
			continue
		}
		name, err := r.reopen(p.Tabs[i], running)
		if err != nil {
			return opened, err
		}
		if name != "" {
			opened = append(opened, name)
		}
	}
	return opened, nil
}

// extraFlags re-checks flags read from disk and drops a switch Command
// already passes (claude --dangerously-skip-permissions --resume, say).
func (r *Restorer) extraFlags(flags []string) []string {
	given := strings.Fields(r.Claude.Command)
	var extra []string
	for _, f := range claudeFlags(append([]string{""}, flags...)) {
		if takesValue, known := keptFlags[f]; known && !takesValue && slices.Contains(given, f) {
			continue
		}
		extra = append(extra, f)
	}
	return extra
}

// reopen opens one tab of a snapshot and returns the name it shows, "" when it
// could not come back (its transcript gone).
func (r *Restorer) reopen(t SnapTab, running map[string]int) (string, error) {
	var wid, name string
	var err error
	if t.Conv != "" {
		c, ok := r.Claude.find(t.Conv, running)
		if !ok {
			return "", nil
		}
		c.Folder, c.Name = t.Folder, cmp.Or(t.Name, c.Name)
		if wid, err = r.open(c, r.extraFlags(t.Flags)); err != nil {
			return "", err
		}
		r.recent[c.ID], name = time.Now(), windowName(c)
	} else {
		dir := t.Dir
		if st, err := os.Stat(dir); err != nil || !st.IsDir() {
			dir = ""
		}
		if validName(t.Name) != nil {
			t.Name = ""
		}
		if wid, err = r.Tmux.CreateAt(t.Name, dir); err != nil {
			return "", err
		}
		r.Tmux.SetFolder(wid, t.Folder) // a folder that cannot come back leaves it outside one
		name = cmp.Or(t.Name, t.Dir)
	}
	if t.Pinned {
		r.Tmux.SetPinned(wid, true)
	}
	return name, nil
}
