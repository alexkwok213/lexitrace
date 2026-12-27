const DEFAULT_SERVER = "https://lexitrace-sigma.vercel.app";
const MAX_UPLOAD_IMAGES = 15;

const el = {
  authBadge: document.getElementById("auth-badge"),
  serverUrl: document.getElementById("server-url"),
  checkConnBtn: document.getElementById("check-conn-btn"),
  loginCard: document.getElementById("login-card"),
  loginEmail: document.getElementById("login-email"),
  loginPassword: document.getElementById("login-password"),
  loginBtn: document.getElementById("login-btn"),
  extractStats: document.getElementById("extract-stats"),
  reExtractBtn: document.getElementById("re-extract-btn"),
  docTitle: document.getElementById("doc-title"),
  docAuthor: document.getElementById("doc-author"),
  docTags: document.getElementById("doc-tags"),
  saveImages: document.getElementById("save-images"),
  clipBtn: document.getElementById("clip-btn"),
  statusBox: document.getElementById("status-box"),
  successActions: document.getElementById("success-actions"),
  openDocLink: document.getElementById("open-doc-link"),
};

let extractedData = null;
let serverMeta = null;
let authSession = null;
let logoutBtn = null;

function normalizeServerUrl(raw) {
  return (raw || "").trim().replace(/\/+$/, "");
}

function setStatus(message, type = "info") {
  if (!message) {
    el.statusBox.className = "status-box hidden";
    el.statusBox.textContent = "";
    return;
  }
  el.statusBox.className = `status-box status-${type}`;
  el.statusBox.textContent = message;
}

function setBadge(text, variant = "muted") {
  el.authBadge.textContent = text;
  el.authBadge.className = `badge badge-${variant}`;
}

function setLogoutVisible(visible) {
  if (visible && !logoutBtn) {
    logoutBtn = document.createElement("button");
    logoutBtn.type = "button";
    logoutBtn.textContent = "退出";
    logoutBtn.style.cssText =
      "margin-left:6px;font-size:11px;color:#0071e3;background:none;border:none;cursor:pointer;padding:2px 4px;";
    logoutBtn.addEventListener("click", handleLogout);
    el.authBadge.insertAdjacentElement("afterend", logoutBtn);
  }
  if (logoutBtn) logoutBtn.style.display = visible ? "inline-block" : "none";
}

async function savePrefs() {
  await chrome.storage.local.set({
    serverUrl: normalizeServerUrl(el.serverUrl.value) || DEFAULT_SERVER,
    defaultTags: el.docTags.value.trim(),
    saveImages: el.saveImages.checked,
  });
}

async function persistSession(session) {
  authSession = session || null;
  await chrome.storage.local.set({ authSession: authSession });
}

async function getValidAccessToken(base) {
  if (!authSession?.access_token) return null;
  const nowSec = Math.floor(Date.now() / 1000);
  if (!authSession.expires_at || nowSec < authSession.expires_at - 60) {
    return authSession.access_token;
  }
  if (!authSession.refresh_token) return null;
  try {
    const res = await fetch(`${base}/api/auth`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "refresh", refreshToken: authSession.refresh_token }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.session) {
      await persistSession(data.session);
      return authSession.access_token;
    }
  } catch {
    // fall through to clear
  }
  await persistSession(null);
  return null;
}

async function apiFetch(base, path, options = {}) {
  const token = await getValidAccessToken(base);
  const headers = { ...(options.headers || {}) };
  if (token) headers["Authorization"] = `Bearer ${token}`;
  const res = await fetch(`${base}${path}`, {
    ...options,
    headers,
    credentials: "include",
  });
  return res;
}

async function checkServerConnection() {
  const base = normalizeServerUrl(el.serverUrl.value);
  if (!base) {
    setBadge("未填地址", "warn");
    return null;
  }
  setBadge("连接中...", "muted");
  el.loginCard.classList.add("hidden");

  try {
    const res = await apiFetch(base, "/api/clip", { method: "GET" });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);

    serverMeta = data;
    setLogoutVisible(Boolean(data.authenticated));
    if (data.authenticated) {
      setBadge("已登录云端", "ok");
      el.loginCard.classList.add("hidden");
    } else if (data.requiresLogin) {
      setBadge("需登录", "warn");
      el.loginCard.classList.remove("hidden");
    } else {
      setBadge("本地模式", "ok");
      el.loginCard.classList.add("hidden");
    }
    updateClipButtonState();
    return data;
  } catch (err) {
    serverMeta = null;
    setLogoutVisible(false);
    setBadge("连接失败", "err");
    setStatus(`无法连接 ${base}：${err.message || "网络错误"}`, "err");
    updateClipButtonState();
    return null;
  }
}

function updateClipButtonState() {
  const hasBlocks = Boolean(extractedData && extractedData.blocks && extractedData.blocks.length > 0);
  const blockedByAuth = Boolean(serverMeta && serverMeta.requiresLogin);
  el.clipBtn.disabled = !hasBlocks || blockedByAuth || !serverMeta;
}

async function extractCurrentTab() {
  el.extractStats.textContent = "正在提取当前网页正文与图片...";
  el.clipBtn.disabled = true;
  el.successActions.classList.add("hidden");
  setStatus("");

  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id || !tab.url || !/^https?:\/\//i.test(tab.url)) {
      el.extractStats.textContent = "当前标签页不是普通网页（无法剪藏浏览器内部页面）";
      extractedData = null;
      updateClipButtonState();
      return;
    }

    const results = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ["extractor.js"],
    });
    const result = results?.[0]?.result;
    if (!result || !Array.isArray(result.blocks) || result.blocks.length === 0) {
      el.extractStats.textContent = "未提取到正文段落，请确认页面加载完成后重试";
      extractedData = null;
      updateClipButtonState();
      return;
    }

    extractedData = result;
    el.docTitle.value = result.title || tab.title || "";
    el.docAuthor.value = result.author || "";

    const imgCount = result.blocks.filter((b) => b.type === "image").length;
    const textCount = result.blocks.length - imgCount;
    el.extractStats.textContent = `已识别 ${textCount} 段正文 · ${imgCount} 张图片`;
    updateClipButtonState();
  } catch (err) {
    extractedData = null;
    el.extractStats.textContent = `提取失败：${err.message || "无权限读取当前页面"}`;
    updateClipButtonState();
  }
}

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

async function compressImageBlob(blob) {
  if (blob.type === "image/svg+xml") {
    return blobToDataUrl(blob);
  }
  let source = null;
  let width = 0;
  let height = 0;
  let cleanup = () => {};
  if (typeof createImageBitmap === "function") {
    try {
      const bmp = await createImageBitmap(blob);
      source = bmp;
      width = bmp.width;
      height = bmp.height;
      cleanup = () => bmp.close();
    } catch {
      source = null;
    }
  }
  if (!source) {
    const url = URL.createObjectURL(blob);
    const img = await new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error("图片解码失败"));
      image.src = url;
    });
    source = img;
    width = img.naturalWidth || img.width;
    height = img.naturalHeight || img.height;
    cleanup = () => URL.revokeObjectURL(url);
  }

  try {
    let scale = Math.min(1, 1400 / Math.max(width, height || 1));
    for (let i = 0; i < 5; i++) {
      const w = Math.max(320, Math.round(width * scale));
      const h = Math.max(240, Math.round(height * scale));
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(source, 0, 0, w, h);
      const quality = Math.max(0.55, 0.84 - i * 0.07);
      const dataUrl = canvas.toDataURL("image/webp", quality);
      const bytes = ((dataUrl.split(",")[1]?.length || 0) * 3) / 4;
      if (bytes <= 320 * 1024 || i === 4) return dataUrl;
      scale *= 0.82;
    }
  } finally {
    cleanup();
  }
  return blobToDataUrl(blob);
}

async function fetchAndUploadImage(baseUrl, imageUrl, docId, idx) {
  try {
    const imgRes = await fetch(imageUrl, { credentials: "include" });
    if (!imgRes.ok) return null;
    const blob = await imgRes.blob();
    if (!blob.type.startsWith("image/") || blob.size === 0 || blob.size > 20 * 1024 * 1024) {
      return null;
    }

    const dataUrl = await compressImageBlob(blob);
    const uploadRes = await apiFetch(baseUrl, "/api/assets/upload", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ dataUrl, filename: `web-img-${idx + 1}.webp`, docId }),
    });
    const uploadData = await uploadRes.json();
    if (!uploadRes.ok || !uploadData.url) return null;
    return uploadData.url;
  } catch {
    return null;
  }
}

async function handleLogin() {
  const base = normalizeServerUrl(el.serverUrl.value);
  const email = el.loginEmail.value.trim();
  const password = el.loginPassword.value;
  if (!email || !password) {
    setStatus("请输入邮箱和密码", "err");
    return;
  }

  el.loginBtn.disabled = true;
  setStatus("正在登录...", "info");
  try {
    const res = await fetch(`${base}/api/auth`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "signin", email, password }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "登录失败");
    if (data.session) {
      await persistSession(data.session);
    }
    el.loginPassword.value = "";
    await checkServerConnection();
    setStatus("已登录云端账号", "ok");
  } catch (err) {
    setStatus(`登录失败：${err.message || "请检查账号密码"}`, "err");
  } finally {
    el.loginBtn.disabled = false;
  }
}

async function handleLogout() {
  const base = normalizeServerUrl(el.serverUrl.value);
  const token = authSession?.access_token;
  try {
    await fetch(`${base}/api/auth`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ action: "signout" }),
    });
  } catch {
    // local signout still completes
  }
  await persistSession(null);
  setStatus("已退出登录", "info");
  await checkServerConnection();
}

async function handleClip() {
  if (!extractedData) return;
  const base = normalizeServerUrl(el.serverUrl.value);
  if (!base) return;

  await savePrefs();
  el.clipBtn.disabled = true;
  el.successActions.classList.add("hidden");

  try {
    const docId = `doc-clip-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const blocks = extractedData.blocks.map((b) => ({ ...b }));
    const shouldSaveImages = el.saveImages.checked;

    if (shouldSaveImages) {
      const imgIndices = [];
      blocks.forEach((b, i) => {
        if (b.type === "image" && b.url) imgIndices.push(i);
      });

      const toUpload = imgIndices.slice(0, MAX_UPLOAD_IMAGES);
      let uploadedOk = 0;

      for (let i = 0; i < toUpload.length; i++) {
        const bIdx = toUpload[i];
        setStatus(`正在处理图片 (${i + 1}/${toUpload.length})...`, "info");
        const storedUrl = await fetchAndUploadImage(base, blocks[bIdx].url, docId, i);
        if (storedUrl) {
          blocks[bIdx].url = storedUrl;
          uploadedOk++;
        }
      }

      if (toUpload.length > 0) {
        setStatus(`图片已处理 ${uploadedOk}/${toUpload.length}，正在保存文章...`, "info");
      }
    } else {
      setStatus("正在保存网页正文...", "info");
    }

    const tags = el.docTags.value
      .split(/[,，]/)
      .map((t) => t.trim())
      .filter(Boolean);

    const res = await apiFetch(base, "/api/clip", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        docId,
        title: el.docTitle.value.trim() || extractedData.title,
        author: el.docAuthor.value.trim() || extractedData.author,
        sourceUrl: extractedData.sourceUrl,
        summary: extractedData.summary,
        tags,
        blocks,
      }),
    });

    const data = await res.json();
    if (!res.ok) {
      if (data.code === "AUTH_REQUIRED") {
        el.loginCard.classList.remove("hidden");
        setLogoutVisible(false);
      }
      throw new Error(data.error || `剪藏失败 (HTTP ${res.status})`);
    }

    setStatus(
      `已保存 ${data.paragraphCount} 段内容（含 ${data.imageCount} 张图片）`,
      "ok"
    );
    el.openDocLink.href = data.openUrl || `${base}/app?doc=${encodeURIComponent(data.docId)}`;
    el.successActions.classList.remove("hidden");
  } catch (err) {
    setStatus(err.message || "剪藏失败", "err");
  } finally {
    updateClipButtonState();
  }
}

async function init() {
  const stored = await chrome.storage.local.get(["serverUrl", "defaultTags", "saveImages", "authSession"]);
  el.serverUrl.value = stored.serverUrl || DEFAULT_SERVER;
  if (stored.defaultTags) el.docTags.value = stored.defaultTags;
  if (typeof stored.saveImages === "boolean") el.saveImages.checked = stored.saveImages;
  authSession = stored.authSession || null;

  document.querySelectorAll(".chip[data-preset]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      el.serverUrl.value = btn.getAttribute("data-preset") || DEFAULT_SERVER;
      await savePrefs();
      await checkServerConnection();
    });
  });

  el.checkConnBtn.addEventListener("click", async () => {
    await savePrefs();
    await checkServerConnection();
  });
  el.loginBtn.addEventListener("click", handleLogin);
  el.reExtractBtn.addEventListener("click", extractCurrentTab);
  el.clipBtn.addEventListener("click", handleClip);

  await Promise.all([checkServerConnection(), extractCurrentTab()]);
}

init();
