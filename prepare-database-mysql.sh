#!/bin/bash

set -eo pipefail

# read variables from environment
db_host=${CNPMCORE_DATABASE_HOST:-127.0.0.1}
db_port=${CNPMCORE_DATABASE_PORT:-3306}
db_username=${CNPMCORE_DATABASE_USER:-root}
db_password=${CNPMCORE_DATABASE_PASSWORD:-} # default to empty password
db_name=${CNPMCORE_DATABASE_NAME:-cnpmcore_unittest}

# prepare MySQL param
param="-h $db_host -P $db_port -u $db_username"
if [ -n "$db_password" ]; then
  param="$param -p$db_password"
fi

if [ "$CI" ]; then
  echo "⛷️ Skipping database creation in CI environment."
else
  # reset database
  echo "️😈 Reset database $db_name in local"
  mysql $param -e "DROP DATABASE IF EXISTS $db_name"
  mysql $param -e "CREATE DATABASE $db_name CHARACTER SET utf8"
fi


# find all sql files and sort
sql_files=$(ls sql/mysql/*.sql | sort)
echo "🤖 Running the following SQL files:"

# execute sql files
for file in $sql_files; do
  echo "🔖 Running $file..."
  mysql $param $db_name < "$file"
done

echo "🎉 prepare database $db_name done"
mysql $param -e "USE $db_name; SHOW TABLES;"

# Create per-worker databases for vitest parallel execution
# Default to the number of CPU cores
cpu_cores=$(nproc 2>/dev/null || sysctl -n hw.ncpu 2>/dev/null || echo 4)
max_workers=${CNPMCORE_TEST_WORKERS:-$cpu_cores}
prepare_worker_database() {
  echo "😈 Reset worker database $1"
  mysql $param -e "DROP DATABASE IF EXISTS $1; CREATE DATABASE $1 CHARACTER SET utf8"
  cat $sql_files | mysql $param "$1"
}
# if one fails, let the others finish before this script exits
trap wait EXIT
# VITEST_POOL_ID starts from 1. Run 8 at a time, to stay below the connection limit of the server.
for ((i = 1; i <= max_workers; i += 8)); do
  pids=()
  for ((j = i; j < i + 8 && j <= max_workers; j++)); do
    prepare_worker_database "${db_name}_${j}" &
    pids+=($!)
  done
  # wait for each one, so that a failure also fails this script
  for pid in "${pids[@]}"; do
    wait "$pid"
  done
done
echo "🎉 prepare worker databases done"
