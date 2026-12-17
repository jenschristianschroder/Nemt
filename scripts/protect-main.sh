#!/usr/bin/env bash
# Run once as a repository administrator. Preserve all unrelated rulesets.
set -euo pipefail
repo=jenschristianschroder/Nemt
name='Nemt verified main'
rules=$(gh api "repos/$repo/rulesets" --paginate --jq '.[].name')
if grep -Fxq "$name" <<< "$rules"; then
  echo 'Nemt ruleset already exists. Review it in Settings > Rules.'
  exit 0
fi
gh api --method POST "repos/$repo/rulesets" --input - --jq '[.name,.enforcement]' <<'JSON'
{
  "name":"Nemt verified main",
  "target":"branch",
  "enforcement":"active",
  "conditions":{"ref_name":{"include":["refs/heads/main"],"exclude":[]}},
  "rules":[
    {"type":"deletion"},
    {"type":"non_fast_forward"},
    {"type":"pull_request","parameters":{
      "allowed_merge_methods":["merge","squash","rebase"],
      "dismiss_stale_reviews_on_push":false,
      "require_code_owner_review":false,
      "require_last_push_approval":false,
      "required_approving_review_count":0,
      "required_review_thread_resolution":true
    }},
    {"type":"required_status_checks","parameters":{
      "strict_required_status_checks_policy":true,
      "required_status_checks":[{"context":"Verify Nemt","integration_id":15368}]
    }}
  ]
}
JSON
