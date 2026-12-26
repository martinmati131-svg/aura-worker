---
layout: default
title: Project Aura Docs
description: Documentation and Live Telemetry for Project Aura
theme: minima
---

# Project Aura Docs

Documentation and live telemetry for **Project Aura**.

- Blog & Feed: [Aura Intelligence on Blogger](https://auraintelligence1.blogspot.com)
- API Health: `https://aura.powerdreams.top/health`

<section id="aura-blog">
  <h2>Aura Intelligence Feed</h2>
  <ul id="aura-blog-posts"></ul>
</section>

<script>
  window.renderAuraBlog = function (data) {
    const list = document.getElementById("aura-blog-posts");
    if (!list) return;
    const entries = (data && data.feed && data.feed.entry) || [];
    list.innerHTML = entries
      .slice(0, 8)
      .map((entry) => {
        const title = (entry.title && entry.title.$t) || "Untitled";
        const linkObj = (entry.link || []).find((l) => l.rel === "alternate");
        const href = (linkObj && linkObj.href) || "https://auraintelligence1.blogspot.com";
        return `<li><a href="${href}" target="_blank" rel="noopener">${title}</a></li>`;
      })
      .join("");
  };
</script>
<script src="https://auraintelligence1.blogspot.com/feeds/posts/default?alt=json-in-script&callback=renderAuraBlog"></script>
