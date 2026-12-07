package devbox

import (
	"context"
	"errors"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"time"
)

// Voice coding (M26-M27, docs/voice.md): text spoken on the Code page is typed into a session, and the session's
// latest turn is read back.

// MaxSay is the most text sent at once, the same limit the agent applies.
const MaxSay = 2000

// ErrNothingToSay is empty text.
var ErrNothingToSay = errors.New("nothing to send")

var (
	lineBreaks = regexp.MustCompile(`[\r\n\t]+`)
	controls   = regexp.MustCompile(`[\x00-\x1f\x7f]`)
	spaces     = regexp.MustCompile(` {2,}`)
)

// CleanSay is what the agent will type: one line, no control characters, at most MaxSay characters.
func CleanSay(text string) string {
	text = controls.ReplaceAllString(lineBreaks.ReplaceAllString(text, " "), "")
	text = strings.TrimSpace(spaces.ReplaceAllString(text, " "))
	if r := []rune(text); len(r) > MaxSay {
		text = string(r[:MaxSay])
	}
	return text
}

// Say types text into one of the agent's sessions and presses Enter.
func (b *Box) Say(ctx context.Context, name, text string) (string, error) {
	text = CleanSay(text)
	if text == "" {
		return "", ErrNothingToSay
	}
	s, ok, err := b.settings()
	if err != nil {
		return "", err
	}
	if !ok {
		return "", ErrUnknownRepo
	}
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	var out struct{ Sent string }
	err = b.call(ctx, http.MethodPost, s.Agent+"/sessions/"+url.PathEscape(name)+"/input", nil, map[string]string{"text": text}, &out)
	var refused *replyError
	if errors.As(err, &refused) {
		return "", &AgentError{Status: refused.Status, Message: refused.Message}
	}
	return out.Sent, err
}
