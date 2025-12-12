#!/usr/bin/env bash
# Check if a DigitalOcean Spaces bucket exists by probing its endpoint.
# Usage: check_bucket_exists.sh <bucket> <region>
set -e
BUCKET="$1"
REGION="$2"
if [ -z "$BUCKET" ] || [ -z "$REGION" ]; then
  echo "{\"exists\":false}"
  exit 0
fi
URL="https://${BUCKET}.${REGION}.digitaloceanspaces.com"
# Try a HEAD request. If we get 200 or 403, bucket exists (403 = exists but forbidden).
HTTP_CODE=$(curl -s -o /dev/null -w "%{http_code}" --head "$URL" || echo "000")
if [ "$HTTP_CODE" = "200" ] || [ "$HTTP_CODE" = "403" ] || [ "$HTTP_CODE" = "301" ]; then
  echo "{\"exists\":\"true\"}"
else
  echo "{\"exists\":\"false\"}"
fi
