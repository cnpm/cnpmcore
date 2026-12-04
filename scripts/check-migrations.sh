#!/usr/bin/env bash
set -euo pipefail

base=${1:?Pass the base commit to compare migrations against}
paths=(sql/mysql sql/postgresql)

# The two engines have different initial schemas. Compare only additions since the base.
git diff --exit-code --no-renames --diff-filter=MDT "$base" -- "${paths[@]}"
added() {
  git diff --name-only --no-renames --diff-filter=A "$base" -- "sql/$1/*.sql" | cut -d/ -f3-
}
diff -u --label MySQL --label PostgreSQL <(added mysql) <(added postgresql)
