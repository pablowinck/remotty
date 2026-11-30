// Package mcp lets an agent drive remotty's windows over the Model Context
// Protocol: one JSON-RPC 2.0 message per line on stdin/stdout, which is all an
// MCP stdio server is, so it needs no SDK.
package mcp

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"io"
	"sync"

	"github.com/pablowinck/remotty/internal/buildinfo"
)

const latestProtocol = "2025-06-18"

type request struct {
	JSONRPC string          `json:"jsonrpc"`
	ID      json.RawMessage `json:"id,omitempty"` // absent on a notification
	Method  string          `json:"method"`
	Params  json.RawMessage `json:"params,omitempty"`
}

type response struct {
	JSONRPC string          `json:"jsonrpc"`
	ID      json.RawMessage `json:"id"`
	Result  any             `json:"result,omitempty"`
	Error   *rpcError       `json:"error,omitempty"`
}

type rpcError struct {
	Code    int    `json:"code"`
	Message string `json:"message"`
}

// Serve answers requests from in on out until in ends. Only out carries the
// protocol: anything else written to stdout would corrupt the stream.
// wait_agent runs beside the loop, since it can take minutes; every other call
// runs in it, in order, so a send_text and the send_keys after it never swap.
func Serve(in io.Reader, out io.Writer, tools Toolbox) error {
	s := &server{tools: tools, enc: json.NewEncoder(out), cancels: map[string]context.CancelFunc{}}
	defer s.waits.Wait()          // a wait still running answers before Serve returns
	reader := bufio.NewReader(in) // not a Scanner: its line limit would cap send_text
	for {
		line, err := reader.ReadBytes('\n')
		if len(line) > 0 {
			if werr := s.handleLine(line); werr != nil {
				return werr
			}
		}
		if errors.Is(err, io.EOF) {
			return nil
		}
		if err != nil {
			return err
		}
	}
}

type server struct {
	tools   Toolbox
	enc     *json.Encoder
	sending sync.Mutex                    // a wait_agent answers from its own goroutine
	mu      sync.Mutex                    // guards cancels
	cancels map[string]context.CancelFunc // by request id, for each wait_agent running
	waits   sync.WaitGroup
}

func (s *server) handleLine(line []byte) error {
	var req request
	if err := json.Unmarshal(line, &req); err != nil {
		return s.send(&response{JSONRPC: "2.0", ID: json.RawMessage("null"), Error: &rpcError{-32700, "parse error"}})
	}
	if req.ID == nil {
		s.notified(req) // notifications want no answer
		return nil
	}
	if isWait(req) {
		s.wait(req)
		return nil
	}
	result, rerr := dispatch(context.Background(), req, s.tools)
	return s.send(&response{JSONRPC: "2.0", ID: req.ID, Result: result, Error: rerr})
}

func (s *server) send(resp *response) error {
	s.sending.Lock()
	defer s.sending.Unlock()
	return s.enc.Encode(resp)
}

// wait runs a wait_agent in its own goroutine. A cancelled one gets no answer:
// the spec says so, and the client already gave up on it.
func (s *server) wait(req request) {
	ctx, cancel := context.WithCancel(context.Background())
	s.mu.Lock()
	s.cancels[string(req.ID)] = cancel
	s.mu.Unlock()
	s.waits.Add(1)
	go func() {
		defer s.waits.Done()
		result, rerr := dispatch(ctx, req, s.tools)
		s.mu.Lock()
		delete(s.cancels, string(req.ID))
		cancelled := ctx.Err() != nil // checked under mu: no cancel can land after it
		s.mu.Unlock()
		cancel()
		if !cancelled {
			s.send(&response{JSONRPC: "2.0", ID: req.ID, Result: result, Error: rerr})
		}
	}()
}

// notified acts on notifications/cancelled; the rest (initialized) need
// nothing. The key is the raw id, so the number 1 and the string "1" differ.
func (s *server) notified(req request) {
	if req.Method != "notifications/cancelled" {
		return
	}
	var p struct {
		RequestID json.RawMessage `json:"requestId"`
	}
	json.Unmarshal(req.Params, &p)
	s.mu.Lock()
	defer s.mu.Unlock()
	if cancel, found := s.cancels[string(p.RequestID)]; found {
		cancel()
	}
}

func isWait(req request) bool {
	var call struct {
		Name string `json:"name"`
	}
	return req.Method == "tools/call" && json.Unmarshal(req.Params, &call) == nil && call.Name == "wait_agent"
}

func dispatch(ctx context.Context, req request, tools Toolbox) (any, *rpcError) {
	switch req.Method {
	case "initialize":
		return initialize(req.Params), nil
	case "ping":
		return struct{}{}, nil
	case "tools/list":
		return map[string]any{"tools": tools.list()}, nil
	case "tools/call":
		var call struct {
			Name      string          `json:"name"`
			Arguments json.RawMessage `json:"arguments"`
		}
		if err := json.Unmarshal(req.Params, &call); err != nil {
			return nil, &rpcError{-32602, "invalid params"}
		}
		return tools.call(ctx, call.Name, call.Arguments)
	}
	return nil, &rpcError{-32601, "method not found: " + req.Method}
}

// initialize agrees to the client's protocol version: the few methods served
// here are the same in every version so far.
func initialize(params json.RawMessage) map[string]any {
	var p struct {
		ProtocolVersion string `json:"protocolVersion"`
	}
	json.Unmarshal(params, &p)
	version := p.ProtocolVersion
	if version == "" {
		version = latestProtocol
	}
	return map[string]any{
		"protocolVersion": version,
		"capabilities":    map[string]any{"tools": map[string]any{}},
		"serverInfo":      map[string]string{"name": "remotty", "version": buildinfo.Version()},
		"instructions":    instructions,
	}
}

const instructions = `Drives the tmux windows remotty shows as agent tabs. Call list_agents first: ids look like "@3", and the window you run in is marked self. ` +
	`To talk to another agent, send_text it a prompt, then wait_agent: it returns the screen once the agent is done. ` +
	`To answer a menu or a question (Claude Code's multiple choice), read the options on that screen (or read_screen), then send_keys (a digit, or Up/Down then Enter). ` +
	`Folders nest; a path like "jobs/seo" is the folder seo inside jobs.`
