package sessions

import (
	"encoding/json"
	"errors"
	"net/http"
	"strconv"
	"time"
)

// Routes registers the window API on mux. wrap applies authentication to each
// route; attach serves the terminal WebSocket for one window's argv.
func (t Tmux) Routes(mux *http.ServeMux, wrap func(http.HandlerFunc) http.HandlerFunc, attach func(w http.ResponseWriter, r *http.Request, argv []string)) {
	mux.HandleFunc("GET /api/windows", wrap(t.handleList))
	mux.HandleFunc("POST /api/windows", wrap(t.handleCreate))
	mux.HandleFunc("PATCH /api/windows/{id}", wrap(t.handleRename))
	mux.HandleFunc("DELETE /api/windows/{id}", wrap(t.handleClose))
	mux.HandleFunc("POST /api/windows/{id}/move", wrap(t.handleMove))
	mux.HandleFunc("POST /api/windows/{id}/duplicate", wrap(t.handleDuplicate))
	mux.HandleFunc("POST /api/windows/{id}/paste", wrap(t.handlePaste))
	mux.HandleFunc("PUT /api/windows/{id}/folder", wrap(t.handleSetFolder))
	mux.HandleFunc("PUT /api/windows/{id}/pinned", wrap(t.handleSetPinned))
	mux.HandleFunc("GET /api/folders", wrap(t.handleFolders))
	mux.HandleFunc("POST /api/folders", wrap(t.handleAddFolder))
	mux.HandleFunc("PATCH /api/folders/{name}", wrap(t.handleRenameFolder))
	mux.HandleFunc("DELETE /api/folders/{name}", wrap(t.handleDeleteFolder))
	mux.HandleFunc("POST /api/folders/{name}/move", wrap(t.handleMoveFolder))
	mux.HandleFunc("PUT /api/folders/{name}/parent", wrap(t.handleNestFolder))
	mux.HandleFunc("GET /api/windows/{id}/tty", wrap(func(w http.ResponseWriter, r *http.Request) {
		argv, err := t.AttachCommand(r.PathValue("id"))
		if respond(w, err) {
			attach(w, r, argv)
		}
	}))
}

func (t Tmux) handleList(w http.ResponseWriter, r *http.Request) {
	list, err := t.List()
	if respond(w, err) {
		writeJSON(w, http.StatusOK, list)
	}
}

type nameBody struct {
	Name string `json:"name"`
}

func (t Tmux) handleCreate(w http.ResponseWriter, r *http.Request) {
	var req nameBody
	if !decode(w, r, &req) {
		return
	}
	id, err := t.Create(req.Name)
	if respond(w, err) {
		writeJSON(w, http.StatusCreated, map[string]string{"id": id})
	}
}

func (t Tmux) handleDuplicate(w http.ResponseWriter, r *http.Request) {
	id, err := t.Duplicate(r.PathValue("id"))
	if respond(w, err) {
		writeJSON(w, http.StatusCreated, map[string]string{"id": id})
	}
}

func (t Tmux) handleRename(w http.ResponseWriter, r *http.Request) {
	var req nameBody
	if decode(w, r, &req) && respond(w, t.Rename(r.PathValue("id"), req.Name)) {
		w.WriteHeader(http.StatusNoContent)
	}
}

type moveBody struct {
	Target string `json:"target"`
	After  bool   `json:"after"`
}

func (t Tmux) handleMove(w http.ResponseWriter, r *http.Request) {
	var req moveBody
	if decode(w, r, &req) && respond(w, t.Move(r.PathValue("id"), req.Target, req.After)) {
		w.WriteHeader(http.StatusNoContent)
	}
}

// handlePaste types an attachment's path into a window that is no longer the one
// on screen, as the page does on the one that is: a paste, then a space.
func (t Tmux) handlePaste(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Text string `json:"text"`
	}
	id := r.PathValue("id")
	if decode(w, r, &req) && respond(w, t.SendText(id, req.Text, false)) && respond(w, t.SendKeys(id, []string{"Space"})) {
		w.WriteHeader(http.StatusNoContent)
	}
}

func (t Tmux) handleFolders(w http.ResponseWriter, r *http.Request) {
	folders, err := t.Folders()
	if respond(w, err) {
		writeJSON(w, http.StatusOK, folders)
	}
}

func (t Tmux) handleAddFolder(w http.ResponseWriter, r *http.Request) {
	var req nameBody
	if decode(w, r, &req) && respond(w, t.AddFolder(req.Name)) {
		w.WriteHeader(http.StatusNoContent)
	}
}

func (t Tmux) handleRenameFolder(w http.ResponseWriter, r *http.Request) {
	var req nameBody
	if decode(w, r, &req) && respond(w, t.RenameFolder(r.PathValue("name"), req.Name)) {
		w.WriteHeader(http.StatusNoContent)
	}
}

func (t Tmux) handleDeleteFolder(w http.ResponseWriter, r *http.Request) {
	if respond(w, t.DeleteFolder(r.PathValue("name"))) {
		w.WriteHeader(http.StatusNoContent)
	}
}

func (t Tmux) handleMoveFolder(w http.ResponseWriter, r *http.Request) {
	var req moveBody
	if decode(w, r, &req) && respond(w, t.MoveFolder(r.PathValue("name"), req.Target, req.After)) {
		w.WriteHeader(http.StatusNoContent)
	}
}

// handleNestFolder takes {"name": ""} to put the folder back at the top level.
func (t Tmux) handleNestFolder(w http.ResponseWriter, r *http.Request) {
	var req nameBody
	if decode(w, r, &req) && respond(w, t.NestFolder(r.PathValue("name"), req.Name)) {
		w.WriteHeader(http.StatusNoContent)
	}
}

// handleSetFolder takes {"name": ""} to put the window back outside any folder.
func (t Tmux) handleSetFolder(w http.ResponseWriter, r *http.Request) {
	var req nameBody
	if decode(w, r, &req) && respond(w, t.SetFolder(r.PathValue("id"), req.Name)) {
		w.WriteHeader(http.StatusNoContent)
	}
}

func (t Tmux) handleSetPinned(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Pinned bool `json:"pinned"`
	}
	if decode(w, r, &req) && respond(w, t.SetPinned(r.PathValue("id"), req.Pinned)) {
		w.WriteHeader(http.StatusNoContent)
	}
}

func (t Tmux) handleClose(w http.ResponseWriter, r *http.Request) {
	if respond(w, t.Close(r.PathValue("id"))) {
		w.WriteHeader(http.StatusNoContent)
	}
}

// RestoreWindow is how far back a conversation counts as "was running" when
// the machine went down: the picker ticks those. ListWindow is how far back it
// offers the rest, unticked.
const (
	RestoreWindow = 2 * time.Hour
	ListWindow    = 24 * time.Hour
)

// Routes registers GET /api/restore, the stopped conversations the picker
// offers, and POST /api/restore, which reopens the ones picked.
func (r *Restorer) Routes(mux *http.ServeMux, wrap func(http.HandlerFunc) http.HandlerFunc) {
	mux.HandleFunc("GET /api/restore", wrap(func(w http.ResponseWriter, req *http.Request) {
		list, err := r.Stopped()
		if respond(w, err) {
			writeJSON(w, http.StatusOK, list)
		}
	}))
	mux.HandleFunc("POST /api/restore", wrap(func(w http.ResponseWriter, req *http.Request) {
		var body struct {
			IDs []string `json:"ids"`
		}
		if !decode(w, req, &body) {
			return
		}
		opened, err := r.Restore(body.IDs)
		if respond(w, err) {
			writeJSON(w, http.StatusOK, opened)
		}
	}))
	r.snapshotRoutes(mux, wrap)
}

// snapshotRoutes: GET /api/snapshots lists the frozen layouts, GET
// /api/snapshots/{id} the tabs of one not open now, POST reopens those picked.
func (r *Restorer) snapshotRoutes(mux *http.ServeMux, wrap func(http.HandlerFunc) http.HandlerFunc) {
	mux.HandleFunc("GET /api/snapshots", wrap(func(w http.ResponseWriter, req *http.Request) {
		list, err := r.Points()
		if respond(w, err) {
			writeJSON(w, http.StatusOK, list)
		}
	}))
	mux.HandleFunc("GET /api/snapshots/{id}", wrap(func(w http.ResponseWriter, req *http.Request) {
		rows, err := r.Point(snapshotID(req))
		if respond(w, err) {
			writeJSON(w, http.StatusOK, rows)
		}
	}))
	mux.HandleFunc("POST /api/snapshots/{id}", wrap(func(w http.ResponseWriter, req *http.Request) {
		var body struct {
			Tabs []int `json:"tabs"`
		}
		if !decode(w, req, &body) {
			return
		}
		opened, err := r.RestorePoint(snapshotID(req), body.Tabs)
		if respond(w, err) {
			writeJSON(w, http.StatusOK, opened)
		}
	}))
}

// snapshotID is 0, which names no snapshot, when the path holds no number.
func snapshotID(req *http.Request) int64 {
	id, _ := strconv.ParseInt(req.PathValue("id"), 10, 64)
	return id
}

// respond maps domain errors to HTTP. It returns false when it wrote an error.
func respond(w http.ResponseWriter, err error) bool {
	switch {
	case err == nil:
		return true
	case errors.Is(err, ErrBadWindowID), errors.Is(err, ErrBadName):
		http.Error(w, err.Error(), http.StatusBadRequest)
	case errors.Is(err, ErrNoWindow), errors.Is(err, ErrNoFolder), errors.Is(err, ErrNoSnapshot):
		http.Error(w, err.Error(), http.StatusNotFound)
	default:
		http.Error(w, err.Error(), http.StatusInternalServerError)
	}
	return false
}

func decode(w http.ResponseWriter, r *http.Request, v any) bool {
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096)).Decode(v); err != nil {
		http.Error(w, "bad request", http.StatusBadRequest)
		return false
	}
	return true
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(v)
}
