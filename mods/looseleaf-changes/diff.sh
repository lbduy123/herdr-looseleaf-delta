#!/bin/sh
# The diff pane: every change of a repo in one delta view, opened at one file.
# The request file ($1) has the repo root, the file to open at, then all files in the panel's order.
# A new request, or a new pane width (zoom), draws it again; n / N go to the next / previous file; q closes the pane.
req=$1
PATH="$HOME/.cargo/bin:$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
dir=$(mktemp -d) || exit 1
trap 'kill "$watcher" 2>/dev/null; rm -rf "$dir" "$req.files"' EXIT
trap 'exit 0' HUP TERM
trap : INT
cols() { stty size </dev/tty 2>/dev/null | cut -d' ' -f2; }

# Untracked files are added (names only) to a copy of the index, so one git diff shows them too;
# nothing is written under .git.
changes() {
  cd "$root" || return
  objects=$(git rev-parse --path-format=absolute --git-path objects)
  base=$(git rev-parse -q --verify HEAD || git hash-object -t tree /dev/null)
  rm -f "$dir/index"; cp "$(git rev-parse --path-format=absolute --git-path index)" "$dir/index" 2>/dev/null
  mkdir -p "$dir/objects"
  export GIT_INDEX_FILE="$dir/index" GIT_OBJECT_DIRECTORY="$dir/objects" GIT_ALTERNATE_OBJECT_DIRECTORIES="$objects"
  git ls-files -z --others --exclude-standard | git -c core.fsmonitor=false --literal-pathspecs add -N --pathspec-from-file=- --pathspec-file-nul
  tail -n +3 "$dir/current" | sed 's/[][*?\\#]/\\&/g' >"$dir/order"
  git -c core.fsmonitor=false -c core.quotePath=false -c core.bigFileThreshold=1m \
    diff "$base" -O"$dir/order" --no-renames --no-ext-diff --no-color --src-prefix=a/ --dst-prefix=b/
}

# Side by side in GitHub's light colors, whatever delta settings the person's git config has.
draw() {
  command -v delta >/dev/null || { cat >/dev/null; echo "This pane needs delta: brew install git-delta (https://github.com/dandavison/delta)"; return; }
  delta --no-gitconfig --side-by-side --line-numbers --true-color=always --paging=never --width="${width:-80}" --light --syntax-theme=GitHub \
    --minus-style='syntax "#ffebe9"' --minus-emph-style='syntax "#ffc1bc"' \
    --plus-style='syntax "#dafbe1"' --plus-emph-style='syntax "#aceebb"' \
    --file-modified-label='Δ' --file-added-label='added:' --file-removed-label='removed:'
}

while kill -0 $$ 2>/dev/null; do
  sleep 0.3
  if [ -e "$req" ] || [ "$(cols)" != "$(cat "$dir/cols" 2>/dev/null)" ]; then pkill -TERM -P $$ -x less; fi
done &
watcher=$!

while :; do
  [ -e "$req" ] && mv -f "$req" "$dir/current"
  [ -e "$dir/current" ] || exit 0
  { IFS= read -r root; IFS= read -r path; } <"$dir/current"
  width=$(cols); echo "$width" >"$dir/cols"
  printf '\033]2;diff: %s\007' "${root##*/}"
  (changes | draw) >"$dir/diff" 2>&1
  [ -s "$dir/diff" ] || echo "No changes" >"$dir/diff"
  # Where each file starts, for the panel: with the prompt's line number it knows the file on screen.
  perl -ne 'BEGIN { open my $f, "<", shift; my @l = <$f>; chomp @l; %known = map { $_ => 1 } @l[2..$#l] }
    s/\e\][^\a\e]*(?:\a|\e\\)|\e\[[0-9;]*[A-Za-z]//g; s/\s+$//;
    next unless s/^(?:Δ|added:|removed:) //;
    s/(?: \([^()]*\)|: [^:]*)$// unless $known{$_};
    print "$.\t$_\n" if $known{$_}' "$dir/current" "$dir/diff" >"$dir/files"
  cp "$dir/files" "$req.files"
  line=$(WANT=$path awk -F '\t' '$2 == ENVIRON["WANT"] { print $1; exit }' "$dir/files")
  # Go to the file, then set the search (^K: without moving) that n / N repeat.
  LESS= less -R -G "-Psn / N  next / previous file    q  close    line %lt" "+${line:-1}g/$(printf '\013')^(Δ|added:|removed:) 
" "$dir/diff"
  [ -e "$req" ] || [ "$(cols)" != "$width" ] || exit 0
done
