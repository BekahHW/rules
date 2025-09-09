#!/bin/bash
set -e
source .env

echo "🎬 Fetching recent session recordings..."

curl -s \
  -H "Authorization: Bearer $POSTHOG_API_KEY" \
  "$POSTHOG_HOST/api/projects/$POSTHOG_PROJECT_ID/session_recordings/?limit=20" \
  | jq '.results[] | {
      id: .id,
      duration: .recording_duration,
      start_url: .start_url,
      click_count: .click_count,
      console_error_count: .console_error_count,
      person: .person.distinct_ids,
      start_time: .start_time
    }' \
  > recent-sessions.json

echo "💾 Recent sessions saved to recent-sessions.json"

# Filter down to sessions where console errors occurred
jq 'select(.console_error_count > 0)' recent-sessions.json > error-sessions.json
echo "🐛 Sessions with errors saved to error-sessions.json"
