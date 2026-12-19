#!/usr/bin/env bash
# Prints, as JSON on stdout, the acuity history of the user who created a read-only API key on the
# app's API Keys page: their `users/{uid}/data/userData` document, with Firestore's typed values
# flattened to plain JSON (`testResults`, `luxDevices`, `userId`).
#
# The key is read from a file, never from an argument or the environment, so it stays out of `ps`
# and shell history. Default file: ~/.config/man-vs-myopia/api-key (owner-only, mode 0600).
#
# Needs bash, curl and jq. The key format and principal email mirror app/src/lib/ApiKeyFormat.ts.
#
# Overrides, for the local emulators (see app/rules-tests/):
#   MVM_API_KEY_FILEPATH, MVM_PROJECT_ID, MVM_AUTH_BASE_URL, MVM_FIRESTORE_BASE_URL
set -euo pipefail

# The web API key in app/src/firebase.ts. It is public: it names the project, it grants nothing.
FIREBASE_WEB_API_KEY='AIzaSyCO1XR2yqK249cv4he7u9kfKY2yn-23clM'
API_KEY_PATTERN='^mvm1\.([A-Za-z0-9]+)\.([0-9a-f]{16})\.([0-9a-f]{64})$'
PRINCIPAL_EMAIL_DOMAIN='api-keys.man-vs-myopia.invalid'

api_key_filepath="${MVM_API_KEY_FILEPATH:-${HOME}/.config/man-vs-myopia/api-key}"
project_id="${MVM_PROJECT_ID:-myopia-data-streams}"
auth_base_url="${MVM_AUTH_BASE_URL:-https://identitytoolkit.googleapis.com}"
firestore_base_url="${MVM_FIRESTORE_BASE_URL:-https://firestore.googleapis.com}"

if [[ ! -r "${api_key_filepath}" ]]; then
    echo "ERROR: No readable API key file at '${api_key_filepath}'" >&2
    exit 1
fi

# GNU stat, then BSD/macOS stat.
api_key_file_mode="$(stat -c '%a' "${api_key_filepath}" 2>/dev/null || stat -f '%Lp' "${api_key_filepath}")"
if [[ ! "${api_key_file_mode}" =~ ^[0-7]?[0-7]00$ ]]; then
    echo "ERROR: '${api_key_filepath}' has mode ${api_key_file_mode}; others could read the key. Run: chmod 600 '${api_key_filepath}'" >&2
    exit 1
fi

api_key="$(tr -d '[:space:]' < "${api_key_filepath}")"
if [[ ! "${api_key}" =~ ${API_KEY_PATTERN} ]]; then
    # Never echo the value: a malformed key may still be most of a real one.
    echo "ERROR: '${api_key_filepath}' does not hold a Man vs Myopia API key (mvm1.<uid>.<id>.<secret>)" >&2
    exit 1
fi
owner_uid="${BASH_REMATCH[1]}"
key_id="${BASH_REMATCH[2]}"
secret="${BASH_REMATCH[3]}"
unset api_key

# The secret reaches jq through its environment and curl through stdin, never through argv.
sign_in_response="$(
    MVM_PRINCIPAL_EMAIL="key-${key_id}@${PRINCIPAL_EMAIL_DOMAIN}" MVM_SECRET="${secret}" \
        jq -n '{email: env.MVM_PRINCIPAL_EMAIL, password: env.MVM_SECRET, returnSecureToken: true}' |
        curl --silent --show-error --globoff \
            --header 'Content-Type: application/json' \
            --data @- \
            "${auth_base_url}/v1/accounts:signInWithPassword?key=${FIREBASE_WEB_API_KEY}"
)"
unset secret

id_token="$(jq -r '.idToken // empty' <<< "${sign_in_response}")"
if [[ -z "${id_token}" ]]; then
    error_message="$(jq -r '.error.message // "no error message"' <<< "${sign_in_response}" 2>/dev/null || echo 'unparseable response')"
    echo "ERROR: Signing in with the API key failed: ${error_message}" >&2
    exit 1
fi

user_data_url="${firestore_base_url}/v1/projects/${project_id}/databases/(default)/documents/users/${owner_uid}/data/userData"
http_status_and_body="$(
    printf 'Authorization: Bearer %s\n' "${id_token}" |
        curl --silent --show-error --globoff \
            --header @- \
            --write-out '\n%{http_code}' \
            "${user_data_url}"
)"
http_status="${http_status_and_body##*$'\n'}"
response_body="${http_status_and_body%$'\n'*}"

if [[ "${http_status}" != "200" ]]; then
    error_message="$(jq -r '.error.message // "no error message"' <<< "${response_body}" 2>/dev/null || echo 'unparseable response')"
    echo "ERROR: Reading acuity history failed with HTTP ${http_status}: ${error_message}" >&2
    echo "A revoked key, or one whose grant was never written, answers 403." >&2
    exit 1
fi

jq '
  def plain:
    if has("mapValue") then (.mapValue.fields // {} | map_values(plain))
    elif has("arrayValue") then (.arrayValue.values // [] | map(plain))
    elif has("integerValue") then (.integerValue | tonumber)
    elif has("doubleValue") then .doubleValue
    elif has("stringValue") then .stringValue
    elif has("booleanValue") then .booleanValue
    elif has("timestampValue") then .timestampValue
    elif has("nullValue") then null
    else error("unhandled Firestore value: \(keys)")
    end;
  .fields // {} | map_values(plain)
' <<< "${response_body}"
