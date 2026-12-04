package sessions

import "errors"

// attentionOption is what an agent needs from you, set by its own hooks
// (`remotty attention`): "ask" while a question or permission prompt waits,
// "done" when it finished a turn nobody was looking at. A hook and not the
// model sets it, so a model that forgot (or lost it in a compaction) cannot
// leave the tab dark. tmux's silence flag, the old signal, stays on once a
// window was quiet for a moment, so it lit almost every tab.
const attentionOption = "@remotty-attention"

var (
	ErrBadPaneID    = errors.New("invalid pane id")
	ErrBadAttention = errors.New(`attention must be "ask", "done" or "clear"`)
)

// SetAttention marks the window holding pane (a hook's $TMUX_PANE). Nothing
// lights while a client shows that window: it is already in front of you.
func (t Tmux) SetAttention(pane, state string) error {
	if !paneIDPattern.MatchString(pane) {
		return ErrBadPaneID
	}
	clear := "set-option -wqu -t " + pane + " " + attentionOption // pane is validated, safe inside a command
	switch state {
	case "clear":
		_, err := t.run("set-option", "-wqu", "-t", pane, attentionOption)
		return err
	case "ask", "done":
		// One tmux call, so a client switching to the window in between is not missed.
		_, err := t.run("if-shell", "-F", "-t", pane, "#{==:#{window_active_clients},0}",
			"set-option -w -t "+pane+" "+attentionOption+" "+state, clear)
		return err
	}
	return ErrBadAttention
}

// clearAttention runs when a browser opens the window: you are looking at it.
func (t Tmux) clearAttention(id string) {
	t.run("set-option", "-wqu", "-t", id, attentionOption) // best effort: only a dot stays lit
}
