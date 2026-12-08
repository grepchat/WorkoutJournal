#!/usr/bin/env bash
set -euo pipefail

cd -- "$(dirname -- "${BASH_SOURCE[0]}")"
env_file=${1:-.env.deploy}
if [[ ! -f "$env_file" ]]; then
  printf 'Deployment settings not found: %s\n' "$env_file" >&2
  exit 1
fi

compose=(docker compose --env-file "$env_file" -f docker-compose.yml)
"${compose[@]}" config --quiet
domain=$("${compose[@]}" config --environment | sed -n 's/^DEPLOY_DOMAIN=//p')
if [[ ! "$domain" =~ ^[[:alnum:]]([[:alnum:].-]*[[:alnum:]])?\.[[:alpha:]][[:alnum:]-]*$ ]]; then
  printf 'Set DEPLOY_DOMAIN to a public hostname without a scheme, port or path.\n' >&2
  exit 1
fi

"${compose[@]}" up --detach --build --wait --wait-timeout 60

url="https://$domain/"
if ! curl --fail --silent --show-error --output /dev/null --retry 12 \
  --retry-all-errors --retry-delay 5 --retry-max-time 75 --max-time 10 "$url"; then
  printf 'HTTPS check failed for %s. Check DNS and the Traefik logs.\n' "$url" >&2
  "${compose[@]}" ps >&2
  exit 1
fi
printf 'WorkoutJournal is available at %s\n' "$url"
