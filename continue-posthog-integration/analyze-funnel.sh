#!/bin/bash
set -e
source .env

if [ -z "$1" ]; then
  echo "Usage: ./analyze-funnel.sh <funnel-file.json>"
  exit 1
fi

FUNNEL_FILE=$1

# Use Continue CLI to analyse the funnel and identify drop‑offs and technical causes
cat "$FUNNEL_FILE" | cn -p "\
Analyze this PostHog funnel data for conversion optimisation opportunities.\n\n\
Instructions:\n\n\
1. Identify steps with more than 15 % drop‑off.\n\
2. Flag any steps with unusually long completion times.\n\
3. Infer potential technical issues (frontend, backend, UX/performance).\n\
4. Suggest specific code files or components that developers should inspect.\n\
5. Assign a priority (High/Medium/Low) based on expected revenue impact.\n\
For each issue, provide a concise description, impacted funnel step, drop‑off rate, suspected cause and recommended investigation area.  Format the results as actionable engineering tasks that could be posted as GitHub/GitLab issues.\n"