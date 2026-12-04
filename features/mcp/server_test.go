package mcp

import (
	"bytes"
	"encoding/json"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/pablowinck/remotty/features/sessions"
)

// newToolbox runs against a private tmux server, never the user's.
func newToolbox(t *testing.T) Toolbox {
	t.Helper()
	dir, err := os.MkdirTemp("", "rtm") // short: a unix socket path caps at 104 bytes on macOS
	if err != nil {
		t.Fatal(err)
	}
	tm := sessions.Tmux{Socket: filepath.Join(dir, "tmux.sock"), Session: "main"}
	t.Cleanup(func() {
		exec.Command("tmux", "-S", tm.Socket, "kill-server").Run()
		os.RemoveAll(dir)
	})
	if err := tm.Ensure(); err != nil {
		t.Fatal(err)
	}
	return Toolbox{Tmux: tm}
}

type reply struct {
	ID     int `json:"id"`
	Result struct {
		ProtocolVersion string `json:"protocolVersion"`
		Tools           []struct {
			Name        string                     `json:"name"`
			InputSchema map[string]json.RawMessage `json:"inputSchema"`
		} `json:"tools"`
		Content []struct {
			Text string `json:"text"`
		} `json:"content"`
		IsError bool `json:"isError"`
	} `json:"result"`
	Error *rpcError `json:"error"`
}

// session feeds lines to Serve and returns one reply per output line.
func session(t *testing.T, b Toolbox, lines ...string) []reply {
	t.Helper()
	var out bytes.Buffer
	if err := Serve(strings.NewReader(strings.Join(lines, "\n")+"\n"), &out, b); err != nil {
		t.Fatalf("serve: %v", err)
	}
	var replies []reply
	for _, l := range strings.Split(strings.TrimSpace(out.String()), "\n") {
		var r reply
		if err := json.Unmarshal([]byte(l), &r); err != nil {
			t.Fatalf("not JSON on stdout: %q", l)
		}
		replies = append(replies, r)
	}
	return replies
}

func call(id int, name, arguments string) string {
	return `{"jsonrpc":"2.0","id":` + itoa(id) + `,"method":"tools/call","params":{"name":"` + name + `","arguments":` + arguments + `}}`
}

func itoa(n int) string { b, _ := json.Marshal(n); return string(b) }

func text(t *testing.T, r reply) string {
	t.Helper()
	if r.Error != nil || len(r.Result.Content) == 0 {
		t.Fatalf("reply %d: no content (error %+v)", r.ID, r.Error)
	}
	return r.Result.Content[0].Text
}

// The handshake every client does; the notification in the middle gets no
// reply, so the second reply is the tools list.
func TestHandshakeAndToolsList(t *testing.T) {
	got := session(t, Toolbox{},
		`{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-03-26","capabilities":{},"clientInfo":{"name":"t","version":"1"}}}`,
		`{"jsonrpc":"2.0","method":"notifications/initialized"}`,
		`{"jsonrpc":"2.0","id":2,"method":"tools/list"}`,
		`{"jsonrpc":"2.0","id":3,"method":"resources/list"}`,
	)
	if len(got) != 3 {
		t.Fatalf("want 3 replies (notification unanswered), got %d: %+v", len(got), got)
	}
	if got[0].ID != 1 || got[0].Result.ProtocolVersion != "2025-03-26" {
		t.Errorf("initialize = %+v", got[0])
	}
	names := map[string]bool{}
	for _, tl := range got[1].Result.Tools {
		names[tl.Name] = true
		// Claude Code rejects the whole list over one null "required".
		if req, has := tl.InputSchema["required"]; has && string(req)[0] != '[' {
			t.Errorf("%s: required is %s, want an array or absent", tl.Name, req)
		}
		if string(tl.InputSchema["type"]) != `"object"` {
			t.Errorf("%s: inputSchema type is %s", tl.Name, tl.InputSchema["type"])
		}
	}
	for _, want := range []string{"list_agents", "create_agent", "send_text", "send_keys", "read_screen", "create_folder", "move_agent", "pin_agent"} {
		if !names[want] {
			t.Errorf("tools/list misses %s", want)
		}
	}
	if got[2].Error == nil || got[2].Error.Code != -32601 {
		t.Errorf("unknown method = %+v, want -32601", got[2])
	}
}

// An orchestrator builds a team: a nested folder, an agent in it running a
// command, and it reads back the result only execution produces.
func TestOrchestratorCreatesAgentInNestedFolderAndReadsIt(t *testing.T) {
	b := newToolbox(t)
	got := session(t, b,
		call(1, "create_folder", `{"name":"jobs"}`),
		call(2, "create_folder", `{"name":"seo","parent":"jobs"}`),
		call(3, "create_agent", `{"name":"redator","folder":"jobs/seo","command":"echo out-$((3*5))"}`),
		call(4, "list_agents", `{}`),
	)
	for _, r := range got[:3] {
		if r.Result.IsError {
			t.Fatalf("call %d failed: %s", r.ID, text(t, r))
		}
	}
	var created struct{ ID string }
	json.Unmarshal([]byte(text(t, got[2])), &created)
	list := text(t, got[3])
	if !strings.Contains(list, `"name":"redator"`) || !strings.Contains(list, `"folder":"jobs/seo"`) || !strings.Contains(list, `"folders":["jobs","jobs/seo"]`) {
		t.Fatalf("list_agents = %s", list)
	}
	waitFor(t, b, created.ID, "out-15")
}

func waitFor(t *testing.T, b Toolbox, id, want string) {
	t.Helper()
	var screen string
	for range 50 {
		r := session(t, b, call(1, "read_screen", `{"id":"`+id+`"}`))
		if screen = text(t, r[0]); strings.Contains(screen, want) {
			return
		}
		time.Sleep(100 * time.Millisecond)
	}
	t.Fatalf("read_screen of %s never showed %q:\n%s", id, want, screen)
}

// A tool's failure reaches the model as an isError result it can read; the
// healthy call next to it proves the server was answering.
func TestToolFailureIsAResultTheModelReads(t *testing.T) {
	b := newToolbox(t)
	got := session(t, b,
		call(1, "send_keys", `{"id":"@999","keys":["Enter"]}`),
		call(2, "send_keys", `{"id":"@0","keys":["rm -rf"]}`),
		call(3, "list_agents", `{}`),
		call(4, "no_such_tool", `{}`),
	)
	if !got[0].Result.IsError || !strings.Contains(text(t, got[0]), "no such window") {
		t.Errorf("missing window = %+v", got[0])
	}
	if !got[1].Result.IsError || !strings.Contains(text(t, got[1]), "invalid key") {
		t.Errorf("bad key = %+v", got[1])
	}
	if got[2].Result.IsError || !strings.Contains(text(t, got[2]), `"id":"@0"`) {
		t.Errorf("list_agents = %+v", got[2])
	}
	if got[3].Error == nil || got[3].Error.Code != -32602 {
		t.Errorf("unknown tool = %+v, want -32602", got[3])
	}
}

// create_folder with a parent must not move an existing top-level folder of
// the same name into it.
func TestCreateNestedFolderKeepsTopLevelNamesake(t *testing.T) {
	b := newToolbox(t)
	got := session(t, b,
		call(1, "create_folder", `{"name":"jobs"}`),
		call(2, "create_folder", `{"name":"seo"}`),
		call(3, "create_folder", `{"name":"seo","parent":"jobs"}`),
		call(4, "list_agents", `{}`),
	)
	if !got[2].Result.IsError {
		t.Errorf("nesting a namesake succeeded: %s", text(t, got[2]))
	}
	if list := text(t, got[3]); !strings.Contains(list, `"folders":["jobs","seo"]`) {
		t.Errorf("folders changed: %s", list)
	}
}

// A create that fails on a missing folder leaves nothing behind, or a retrying
// agent piles up orphan windows and folders.
func TestCreateInMissingFolderLeavesNothing(t *testing.T) {
	b := newToolbox(t)
	got := session(t, b,
		call(1, "create_folder", `{"name":"jobs"}`),
		call(2, "create_agent", `{"name":"x","folder":"nope"}`),
		call(3, "create_folder", `{"name":"seo","parent":"nope"}`),
		call(4, "list_agents", `{}`),
	)
	for _, r := range got[1:3] {
		if !r.Result.IsError || !strings.Contains(text(t, r), "no such folder") {
			t.Errorf("call %d = %+v, want a no such folder error", r.ID, r)
		}
	}
	list := text(t, got[3])
	if !strings.Contains(list, `"id":"@0"`) || !strings.Contains(list, `"folders":["jobs"]`) {
		t.Errorf("want only @0 and jobs: %s", list)
	}
	if strings.Contains(list, `"name":"x"`) {
		t.Errorf("orphan window x left behind: %s", list)
	}
}

// An orchestrator pins the chat it creates, and pin_agent unpins and pins
// again; each step is read back from list_agents.
func TestCreatePinnedThenPinAgent(t *testing.T) {
	b := newToolbox(t)
	got := session(t, b, call(1, "create_agent", `{"name":"fixo","pinned":true}`), call(2, "create_agent", `{"name":"solto"}`))
	var fixo, solto struct{ ID string }
	json.Unmarshal([]byte(text(t, got[0])), &fixo)
	json.Unmarshal([]byte(text(t, got[1])), &solto)
	pinned := func(want string) {
		t.Helper()
		var list struct {
			Agents []struct {
				Name   string
				Pinned bool
			}
		}
		json.Unmarshal([]byte(text(t, session(t, b, call(1, "list_agents", `{}`))[0])), &list)
		var got []string
		for _, a := range list.Agents {
			if a.Pinned {
				got = append(got, a.Name)
			}
		}
		if len(list.Agents) != 3 || strings.Join(got, ",") != want {
			t.Fatalf("pinned = %v of %+v, want %s", got, list.Agents, want)
		}
	}
	pinned("fixo")
	if r := session(t, b, call(1, "pin_agent", `{"id":"`+fixo.ID+`","pinned":false}`), call(2, "pin_agent", `{"id":"`+solto.ID+`"}`)); r[0].Result.IsError || r[1].Result.IsError {
		t.Fatalf("pin_agent failed: %+v", r)
	}
	pinned("solto")
}

func TestListMarksTheCallersOwnWindow(t *testing.T) {
	b := newToolbox(t)
	other, _ := b.Tmux.Create("outro")
	pane, _ := exec.Command("tmux", "-S", b.Tmux.Socket, "display-message", "-p", "-t", other, "#{pane_id}").Output()
	b.Self = b.Tmux.WindowOf(strings.TrimSpace(string(pane)))
	list := text(t, session(t, b, call(1, "list_agents", `{}`))[0])
	if !strings.Contains(list, `"id":"`+other+`","index":2,"name":"outro","active":false,"bell":false,"activity":false,"silence":false,"folder":"","pinned":false,"seen":0,"attention":"","self":true`) {
		t.Fatalf("own window %s not marked self: %s", other, list)
	}
	if strings.Count(list, `"self":true`) != 1 {
		t.Fatalf("more than one self: %s", list)
	}
}

func TestWaitAgentReturnsTheAnswer(t *testing.T) {
	t.Setenv("SHELL", "/bin/sh")
	b := newToolbox(t)
	got := session(t, b,
		call(1, "create_agent", `{"name":"lento","command":"sleep 1; echo resposta-$((8*8)); while :; do date +%N; sleep 0.2; done"}`),
	)
	var created struct{ ID string }
	json.Unmarshal([]byte(text(t, got[0])), &created)
	got = session(t, b, call(2, "wait_agent", `{"id":"`+created.ID+`","until":"resposta-64","timeout_seconds":5}`))
	var waited struct {
		Ready  bool
		Screen string
	}
	if err := json.Unmarshal([]byte(text(t, got[0])), &waited); err != nil || !waited.Ready || !strings.Contains(waited.Screen, "resposta-64") {
		t.Fatalf("wait_agent = %s", text(t, got[0]))
	}
}

// replyWriter hands each reply to the test the moment Serve writes it. Like a
// plain buffer it has no lock, so -race catches two writers that skip Serve's.
type replyWriter struct {
	partial []byte
	ch      chan reply
}

func (w *replyWriter) Write(p []byte) (int, error) {
	w.partial = append(w.partial, p...)
	for i := bytes.IndexByte(w.partial, '\n'); i >= 0; i = bytes.IndexByte(w.partial, '\n') {
		var r reply
		json.Unmarshal(w.partial[:i], &r)
		w.ch <- r
		w.partial = w.partial[i+1:]
	}
	return len(p), nil
}

// serveLive runs Serve as a client does: requests go in while earlier ones run.
// Closing in is the client hanging up; finished closes when Serve returns.
func serveLive(t *testing.T, b Toolbox) (in *os.File, got chan reply, finished chan struct{}) {
	t.Helper()
	inR, in, err := os.Pipe()
	if err != nil {
		t.Fatal(err)
	}
	out := &replyWriter{ch: make(chan reply, 10)}
	finished = make(chan struct{})
	go func() { Serve(inR, out, b); close(finished) }()
	t.Cleanup(func() { in.Close(); <-finished; inR.Close() })
	return in, out.ch, finished
}

func nextReply(t *testing.T, got chan reply, within time.Duration) reply {
	t.Helper()
	select {
	case r := <-got:
		return r
	case <-time.After(within):
		t.Fatalf("no reply within %v", within)
		return reply{}
	}
}

// A wait_agent can take minutes, and the calls behind it waited that long (an
// urgent send_text did, in real use). Now they answer at once; the wait too.
func TestReadScreenAnswersWhileWaitAgentWaits(t *testing.T) {
	b := newToolbox(t)
	id, _ := b.Tmux.Create("alvo")
	in, got, _ := serveLive(t, b)
	fmt.Fprintln(in, call(1, "wait_agent", `{"id":"`+id+`","until":"nunca-chega","timeout_seconds":2}`))
	fmt.Fprintln(in, call(2, "read_screen", `{"id":"`+id+`"}`))
	if r := nextReply(t, got, time.Second); r.ID != 2 || r.Result.IsError {
		t.Fatalf("first reply = %+v, want read_screen's (id 2)", r)
	}
	if r := nextReply(t, got, 5*time.Second); r.ID != 1 || !strings.Contains(text(t, r), `"ready":false`) {
		t.Fatalf("wait_agent = %+v, want its timeout", r)
	}
}

// Waits on one still screen end together and answer from their goroutines at
// once; each answer still comes out whole (go test -race sees a missing lock).
func TestWaitsEndingTogetherAnswerWhole(t *testing.T) {
	b := newToolbox(t)
	id, _ := b.Tmux.Create("alvo")
	in, got, _ := serveLive(t, b)
	for n := 1; n <= 8; n++ {
		fmt.Fprintln(in, call(n, "wait_agent", `{"id":"`+id+`","quiet_seconds":1,"timeout_seconds":10}`))
	}
	seen := map[int]bool{}
	for range 8 {
		r := nextReply(t, got, 5*time.Second)
		if seen[r.ID] || !strings.Contains(text(t, r), `"ready":true`) {
			t.Fatalf("reply %+v (seen %v)", r, seen)
		}
		seen[r.ID] = true
	}
}

// notifications/cancelled ends the wait: no answer to it (the spec says so),
// and Serve returns as soon as stdin closes, so the wait really stopped.
func TestCancelledEndsWaitAgent(t *testing.T) {
	b := newToolbox(t)
	id, _ := b.Tmux.Create("alvo")
	in, got, finished := serveLive(t, b)
	fmt.Fprintln(in, call(1, "wait_agent", `{"id":"`+id+`","until":"nunca-chega","timeout_seconds":30}`))
	fmt.Fprintln(in, `{"jsonrpc":"2.0","method":"notifications/cancelled","params":{"requestId":1,"reason":"t"}}`)
	fmt.Fprintln(in, `{"jsonrpc":"2.0","id":3,"method":"ping"}`)
	if r := nextReply(t, got, time.Second); r.ID != 3 || r.Error != nil {
		t.Fatalf("first reply = %+v, want the ping's (id 3)", r)
	}
	in.Close()
	select {
	case <-finished:
	case <-time.After(time.Second):
		t.Fatal("Serve still running after stdin closed: the cancelled wait goes on")
	}
	select {
	case r := <-got:
		t.Fatalf("answered after the cancel: %+v", r)
	default:
	}
}

func TestSecondsDefaultsAndCaps(t *testing.T) {
	for _, c := range []struct {
		in   float64
		want time.Duration
	}{{0, defaultWait}, {0.5, defaultWait}, {5, 5 * time.Second}, {99999, maxWait}} {
		if got := seconds(c.in, defaultWait, maxWait); got != c.want {
			t.Errorf("seconds(%v) = %v, want %v", c.in, got, c.want)
		}
	}
}
