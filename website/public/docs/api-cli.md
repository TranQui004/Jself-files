# CLI (curl), ShareX & REST API

Upload from scripts, CI pipelines, or ShareX using scoped jself_ API keys and the tmpfiles.org-compatible v1 endpoint.

Source: https://github.com/TranQui004/Jself-files/blob/main/README.md

## 1. Create a Scoped API Key

Open the API Keys tab inside your Jself-files web UI to create a scoped key prefixed with jself_. Keys are shown once and stored solely as SHA-256 hashes. API keys can upload files but are blocked (403) from all /api/admin/* endpoints.

## 2. Upload via curl

*POST /api/v1/upload*

```bash
curl -H "Authorization: Bearer jself_your_api_key" \
  -F "file=@screenshot.png" \
  -F "expire=86400" \
  https://your-instance.example/api/v1/upload
```

| Multipart Field | Values | Description |
| --- | --- | --- |
| file | (binary) | File payload to upload (max MAX_FILE_SIZE_BYTES) |
| expire | 60–31536000 | 0 | forever | TTL in seconds (default 3600 / 1h) |
| max_downloads | integer >= 1 | 1 enables burn-after-reading |
| password | string | Optional link unlock password (PBKDF2-SHA256) |

## 3. ShareX Custom Uploader (.sxcu)

Inside the API Keys tab of your deployed instance, click Export .sxcu to download a pre-configured ShareX uploader profile pointing to your instance and key.
