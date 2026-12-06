---
title: Documentation
---
# Documentation
Worker setup and endpoint details go here.
---
layout: default
title: Telemetry
permalink: /telemetry/
---

# Project Aura — Live Telemetry

<div id="aura-pair-box" style="margin: 1rem 0; padding: 1rem; border: 1px solid #d0d7de; border-radius: 6px;">
  <label for="worker-url"><strong>Worker URL</strong></label><br />
  <input id="worker-url" type="url" value="https://aura-worker.YOUR-SUBDOMAIN.workers.dev" style="width: 100%; max-width: 480px; margin: 0.25rem 0 0.75rem; padding: 0.4rem;" /><br />

  <label for="pair-code"><strong>One-Time Pairing Code</strong></label><br />
  <input id="pair-code" type="text" placeholder="Paste pairing code from /api/pair/create" style="width: 100%; max-width: 320px; margin: 0.25rem 0 0.75rem; padding: 0.4rem;" />
  <button id="pair-btn" type="button" style="padding: 0.45rem 0.9rem; cursor: pointer;">Pair Session</button>
  <button id="clear-btn" type="button" style="padding: 0.45rem 0.9rem; cursor: pointer; margin-left: 0.4rem;">Disconnect</button>
  <p id="pair-status" style="margin-top: 0.5rem; font-size: 0.9rem;"></p>
</div>

<div style="margin: 1rem 0;">
  <button id="refresh-btn" type="button" style="padding: 0.45rem 0.9rem; cursor: pointer;">Refresh Telemetry</button>
  <span id="last-updated" style="margin-left: 0.75rem; font-size: 0.85rem; color: #57606a;"></span>
</div>

<pre id="telemetry-output" style="background: #f6f8fa; padding: 1rem; border-radius: 6px; overflow-x: auto;">Not paired yet.</pre>

<script>
(function () {
  const TOKEN_KEY = "aura_session_token";
  const WORKER_KEY = "aura_worker_url";

  const workerInput = document.getElementById("worker-url");
  const codeInput = document.getElementById("pair-code");
  const statusEl = document.getElementById("pair-status");
  const outputEl = document.getElementById("telemetry-output");
  const updatedEl = document.getElementById("last-updated");

  const savedWorker = localStorage.getItem(WORKER_KEY);
  if (savedWorker) workerInput.value = savedWorker;

  function setStatus(msg) {
    statusEl.textContent = msg;
  }

  async function fetchTelemetry() {
    const baseUrl = workerInput.value.trim().replace(/\/+$/, "");
    const token = sessionStorage.getItem(TOKEN_KEY);
    if (!token) {
      outputEl.textContent = "No active session token. Pair with a one-time code first.";
      return;
    }

    try {
      const res = await fetch(`${baseUrl}/api/telemetry-list`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const text = await res.text();
      if (!res.ok) {
        outputEl.textContent = `HTTP ${res.status}: ${text}`;
        return;
      }
      try {
        outputEl.textContent = JSON.stringify(JSON.parse(text), null, 2);
      } catch {
        outputEl.textContent = text;
      }
      updatedEl.textContent = `Updated ${new Date().toLocaleTimeString()}`;
    } catch (err) {
      outputEl.textContent = `Request failed (check Worker URL & CORS): ${err.message}`;
    }
  }

  document.getElementById("pair-btn").addEventListener("click", async () => {
    const baseUrl = workerInput.value.trim().replace(/\/+$/, "");
    const code = codeInput.value.trim();
    if (!baseUrl || !code) {
      setStatus("Enter both Worker URL and pairing code.");
      return;
    }

    localStorage.setItem(WORKER_KEY, baseUrl);
    setStatus("Exchanging pairing code...");

    try {
      const res = await fetch(`${baseUrl}/api/pair/exchange`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, deviceLabel: "github-pages-telemetry" })
      });
      const data = await res.json();
      if (!res.ok || !data.token) {
        setStatus(`Pairing failed (HTTP ${res.status}): ${JSON.stringify(data)}`);
        return;
      }

      sessionStorage.setItem(TOKEN_KEY, data.token);
      codeInput.value = "";
      setStatus("Paired! Session bearer token stored in sessionStorage.");
      await fetchTelemetry();
    } catch (err) {
      setStatus(`Network/CORS error: ${err.message}`);
    }
  });

  document.getElementById("clear-btn").addEventListener("click", () => {
    sessionStorage.removeItem(TOKEN_KEY);
    setStatus("Disconnected.");
    outputEl.textContent = "Session cleared.";
  });

  document.getElementById("refresh-btn").addEventListener("click", fetchTelemetry);

  if (sessionStorage.getItem(TOKEN_KEY)) {
    setStatus("Active session detected.");
    fetchTelemetry();
  }
})();
</script>
