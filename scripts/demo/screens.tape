# Records the README screenshots and GIF against a fake HOME.
#
#   bun scripts/demo/make-demo-home.ts .demo/home
#   bun run build
#   vhs scripts/demo/screens.tape

Output images/demo.gif

Set Shell "bash"
Set FontSize 15
Set Width 1240
Set Height 620
Set Padding 16
Set TypingSpeed 60ms
Set Theme "Builtin Dark"

Hide
Type `export REPO="$PWD" HOME="$PWD/.demo/home" PS1='$ ' && mkdir -p "$HOME/work/my-app" && cd "$HOME/work/my-app" && alias ccview="bun $REPO/dist/index.js" && clear`
Enter
Sleep 500ms
Show

Type "ccview"
Sleep 300ms
Enter
Sleep 1.5s
Screenshot images/main.png

# Move into the skills list
Type "l"
Sleep 600ms
Type "j"
Sleep 400ms
Type "j"
Sleep 400ms

# Group by plugin / space
Type "s"
Sleep 1s
Screenshot images/group.png

# Usage: how often each skill was used, by the model (auto) and by you (man)
Type "u"
Sleep 1.2s
Screenshot images/usage.png

# Sort by modified time
Type "t"
Sleep 1.2s
Screenshot images/sort.png
Type "t"
Sleep 600ms

# Search
Type "/"
Sleep 300ms
Type "pdf"
Sleep 800ms
Enter
Sleep 400ms

# Open the detail view
Type "l"
Sleep 1.2s
Screenshot images/detail.png
Type "G"
Sleep 1s
Screenshot images/detail-files.png
Type "h"
Sleep 600ms

# Hooks, grouped by where they come from (search filter is cleared first)
Type "/"
Sleep 200ms
Escape
Sleep 300ms
Type "h"
Sleep 300ms
Down
Down
Down
Sleep 300ms
Type "l"
Sleep 1s
Screenshot images/hooks.png
Sleep 1s
