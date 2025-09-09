#!/bin/bash
# daily-session-analysis.sh
set -e
source .env

# Get yesterday's sessions
yesterday=$(date -d "yesterday" +%Y-%m-%d)
echo "📅 Analyzing sessions from $yesterday"

# Fetch sessions from yesterday with date filter
curl -s -H "Authorization: Bearer $POSTHOG_API_KEY" \
  "$POSTHOG_HOST/api/projects/$POSTHOG_PROJECT_ID/session_recordings/?date_from=${yesterday}&limit=100" \
  | jq '.results[] | {
      id: .id,
      duration: .recording_duration,
      start_url: .start_url,
      console_error_count: .console_error_count,
      events_count: .events_count
    }' > daily-sessions.json

# Only analyze if we have problematic sessions
problem_count=$(cat daily-sessions.json | jq -s 'map(select(.console_error_count > 0 or .duration > 600)) | length')

if [ "$problem_count" -gt 0 ]; then
  echo "🚨 Found $problem_count problematic sessions from yesterday"

  cat daily-sessions.json | jq -s 'map(select(.console_error_count > 0 or .duration > 600))' | cn -p "
  Daily PostHog session analysis for $yesterday.

  Identify the most critical issues from yesterday's user sessions:
  1. What new problems emerged?
  2. Are there recurring patterns we should prioritize?
  3. Which issues need immediate developer attention?

  Format as a brief daily report with specific action items.
  " > "daily-report-${yesterday}.md"

  echo "📋 Daily report saved to daily-report-${yesterday}.md"
else
  echo "✅ No significant issues in yesterday's sessions"
fi