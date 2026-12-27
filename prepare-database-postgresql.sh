#!/bin/bash

set -eo pipefail

# read variables from environment
db_host=${POSTGRES_HOST:-127.0.0.1}
db_port=${POSTGRES_PORT:-5432}
db_username=${POSTGRES_USER:-postgres}
db_password=${POSTGRES_PASSWORD:-postgres} # default to empty password
db_name=${CNPMCORE_DATABASE_NAME:-cnpmcore_unittest}

# prepare PostgreSQL param
param=""
if [ -n "$db_host" ]; then
  param="$param --host=$db_host"
fi
if [ -n "$db_port" ]; then
  param="$param --port=$db_port"
fi
if [ -n "$db_username" ]; then
  param="$param --username=$db_username"
fi
if [ -n "$db_password" ]; then
  # https://stackoverflow.com/questions/6405127/how-do-i-specify-a-password-to-psql-non-interactively
  export PGPASSWORD=$db_password
fi

# reset database
echo "️😈 Reset database $db_name in local"
dropdb $param $db_name || echo "ignore database not exists"
# http://www.postgres.cn/docs/15/app-createdb.html
createdb $param --echo --encoding=UTF8 $db_name

# find all sql files and sort
sql_files=$(ls sql/postgresql/*.sql | sort)
echo "🤖 Running the following SQL files:"

# execute sql files
for file in $sql_files; do
  echo "🔖 Running $file..."
  # psql $param --dbname=$db_name --file=$file --echo-all
  psql $param --set=ON_ERROR_STOP=1 --dbname=$db_name --file=$file --quiet
done

echo "🎉 prepare database $db_name done"
# psql $param --dbname=$db_name -c "SELECT * FROM pg_catalog.pg_tables where schemaname = 'public';"
psql $param --dbname=$db_name -c "\dt"

# Create per-worker databases for vitest parallel execution
# Default to the number of CPU cores
cpu_cores=$(nproc 2>/dev/null || sysctl -n hw.ncpu 2>/dev/null || echo 4)
max_workers=${CNPMCORE_TEST_WORKERS:-$cpu_cores}
prepare_worker_database() {
  echo "😈 Reset worker database $1"
  dropdb $param --if-exists "$1"
  createdb $param --echo --encoding=UTF8 "$1"
  cat $sql_files | psql $param --set=ON_ERROR_STOP=1 --dbname="$1" --quiet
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
