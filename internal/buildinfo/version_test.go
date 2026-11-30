package buildinfo

import (
	"runtime/debug"
	"testing"
)

func TestFromKeepsTheStampedVersion(t *testing.T) {
	for _, v := range []string{"v1.0.0", "v1.0.1-0.20261130120000-abcdef123456+dirty", "(devel)"} {
		info := &debug.BuildInfo{Main: debug.Module{Path: "github.com/pablowinck/remotty", Version: v}}
		if got := from(info, true); got != v {
			t.Errorf("from(%q) = %q", v, got)
		}
	}
}

func TestFromWithoutBuildInfoIsDevel(t *testing.T) {
	if got := from(nil, false); got != "(devel)" {
		t.Errorf("no build info = %q, want (devel)", got)
	}
	if got := from(&debug.BuildInfo{}, true); got != "(devel)" {
		t.Errorf("empty version = %q, want (devel)", got)
	}
}
