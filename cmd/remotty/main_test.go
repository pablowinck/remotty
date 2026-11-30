package main

import (
	"bytes"
	"strings"
	"testing"
)

func TestVersionAndDashDashVersionPrintTheVersion(t *testing.T) {
	for _, arg := range []string{"version", "--version"} {
		var out bytes.Buffer
		if err := run([]string{arg}, &out); err != nil {
			t.Fatalf("%s: %v", arg, err)
		}
		// One line, "remotty <version>": scripts and bug reports read it.
		line := out.String()
		if !strings.HasPrefix(line, "remotty ") || strings.Count(line, "\n") != 1 || len(line) <= len("remotty \n") {
			t.Errorf("%s printed %q", arg, line)
		}
	}
}
