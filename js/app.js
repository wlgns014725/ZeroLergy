// ZeroLergy 웹앱 화면 동작
(function () {
  const $ = s => document.querySelector(s);
  const PRODUCTS = window.ZL_PRODUCTS || [];
  const META = window.ZL_META || {};
  const { analyze, allergenNames } = window.ZL_ENGINE;

  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const makerName = m => !m || /알수없음|미상/.test(m) ? "제조사 정보 없음" : m;
  const norm = s => String(s || "").replace(/\s/g, "").toLowerCase();
  // 받침에 따라 이/가 선택
  const iga = w => {
    const c = String(w).charCodeAt(String(w).length - 1);
    return (c >= 0xAC00 && c <= 0xD7A3 && (c - 0xAC00) % 28 !== 0) ? "이" : "가";
  };

  // ---------- 상태 ----------
  const store = {
    get allergies() { try { return JSON.parse(localStorage.getItem("zl_allergies")) || []; } catch { return []; } },
    set allergies(v) { localStorage.setItem("zl_allergies", JSON.stringify(v)); },
    // 이 기기 기록: 같은 제품은 최신 1개만. e = { id, n, m, barcode, status, ocr }
    get history() { try { return JSON.parse(localStorage.getItem("zl_history")) || []; } catch { return []; } },
    set history(v) { localStorage.setItem("zl_history", JSON.stringify(v.slice(0, 100))); },
    addHistory(e) {
      const key = x => x.ocr ? "" : (x.barcode || x.id);
      const h = this.history.filter(x => !key(e) || key(x) !== key(e));
      h.unshift({ ...e, at: new Date().toISOString() });
      this.history = h;
    }
  };

  // ---------- 서버(Supabase) 동기화 ----------
  // 이 기기 저장(localStorage)은 항상 하고, 서버가 연결돼 있으면 서버에도 저장한다.
  const cloud = window.ZL_CLOUD || { enabled: false, init: async () => false };
  function setSyncText() {
    const t = !cloud.enabled ? "이 기기에만 저장돼요."
      : cloud.isMember ? "내 계정에 저장돼서 다른 기기에서 로그인해도 이어져요."
      : "서버에 저장돼서 앱을 다시 열어도 유지돼요.";
    $("#sync-state").textContent = t;
    renderAccount();
  }

  // ---------- 회원가입 / 로그인 ----------
  const TERMS_VERSION = "2026-12-08";
  let authMode = "signup", profile = null, profileLoaded = false, suDraft = [];
  async function refreshProfile() {
    profile = null; profileLoaded = false;
    if (cloud.enabled && cloud.isMember) {
      try { profile = await cloud.loadProfile(); profileLoaded = true; }
      catch (e) { console.warn("[ZeroLergy] 프로필 불러오기 실패", e); }
    }
    renderAccount();
  }
  // 카카오로 처음 로그인했거나 프로필 없이 가입한 회원: 닉네임·알레르기·동의를 받아 가입을 마무리
  const needsCompletion = () => cloud.enabled && cloud.isMember && profileLoaded && !profile;
  // 회원가입 폼의 알레르기 선택: 지금 설정된 값으로 시작
  function renderSignupAllergy() {
    suDraft = store.allergies.slice();
    $("#su-allergy").innerHTML = allergenNames.map(n =>
      `<button type="button" aria-pressed="${suDraft.includes(n)}" data-name="${esc(n)}">${esc(n)}</button>`).join("");
  }
  $("#su-allergy").addEventListener("click", e => {
    const b = e.target.closest("button[data-name]");
    if (!b) return;
    const n = b.dataset.name;
    suDraft = suDraft.includes(n) ? suDraft.filter(x => x !== n) : suDraft.concat(n);
    b.setAttribute("aria-pressed", suDraft.includes(n));
  });
  $("#su-all").addEventListener("change", e => document.querySelectorAll(".su-c").forEach(c => { c.checked = e.target.checked; }));
  document.querySelectorAll(".su-c").forEach(c => c.addEventListener("change", () => {
    $("#su-all").checked = [...document.querySelectorAll(".su-c")].every(x => x.checked);
  }));
  $("#acc-edit-allergy").addEventListener("click", () => { $("#sheet-login").hidden = true; openAllergy(); });
  function renderAccount() {
    const member = cloud.enabled && cloud.isMember;
    $("#login-label").textContent = member ? "내 계정" : "로그인";
    $("#login-title").textContent = needsCompletion() ? "가입 마무리" : member ? "내 계정" : "로그인 / 회원가입";
    const completing = needsCompletion();
    $("#auth-form").hidden = !cloud.enabled || (member && !completing);
    $("#kakao-box").hidden = member;
    $("#email-fields").hidden = member;
    if (completing) {
      $("#signup-extra").hidden = false;
      $("#auth-submit").textContent = "가입 완료";
      if (!$("#su-nick").value && cloud.kakaoName) $("#su-nick").value = cloud.kakaoName.slice(0, 20);
      $("#auth-note").textContent = cloud.kakaoName ? "닉네임은 카카오에서 불러왔어요. 원하는 이름으로 바꿔도 돼요. 나중에 '내 계정'에서도 바꿀 수 있어요." : "";
    } else if (!member) {
      setAuthMode(authMode);
    }
    $("#withdraw-form").hidden = true;
    $("#pw-form").hidden = !(member && cloud.needsPassword && cloud.needsPassword());
    $("#account-box").hidden = !member || completing;
    $("#nick-form").hidden = true;
    $("#acc-edit-nick").hidden = false;
    $("#nick-msg").textContent = "";
    if (member) {
      $("#acc-nick").textContent = profile && profile.nickname ? `${profile.nickname}님` : "회원";
      $("#acc-email").textContent = cloud.email || (cloud.viaKakao ? "카카오 계정으로 로그인" : "");
      const a = store.allergies;
      $("#acc-chips").innerHTML = a.length ? a.map(x => `<span class="chip">${esc(x)}</span>`).join("") : '<span class="chip neutral">선택한 알레르기 없음</span>';
    }
    let msg;
    if (!cloud.enabled) msg = "서버에 연결되지 않아 지금은 로그인할 수 없어요. 알레르기 설정과 기록은 이 기기에 저장돼요.";
    else if (needsCompletion()) msg = `${cloud.viaKakao ? "카카오 로그인이 됐어요. " : ""}닉네임과 내 알레르기를 정하고 동의하면 가입이 끝나요.`;
    else if (member) msg = `${cloud.email || "카카오"} 계정으로 로그인돼 있어요. 알레르기 설정과 기록이 계정에 저장돼요.`;
    else if (cloud.pendingEmail) msg = `${cloud.pendingEmail}(으)로 확인 메일을 보냈어요. 메일의 링크를 누르면 가입이 끝나요. (스팸함도 확인해 주세요)`;
    else msg = "가입하면 다른 기기에서도 내 알레르기 설정과 기록을 그대로 볼 수 있어요.";
    $("#login-state").textContent = msg;
    $("#login-offline").hidden = cloud.enabled;
  }
  function setAuthMode(m) {
    authMode = m;
    $("#tab-signup").classList.toggle("on", m === "signup");
    $("#tab-signin").classList.toggle("on", m === "signin");
    $("#tab-signup").setAttribute("aria-selected", m === "signup");
    $("#tab-signin").setAttribute("aria-selected", m === "signin");
    $("#auth-submit").textContent = m === "signup" ? "가입하기" : "로그인";
    $("#signup-extra").hidden = m !== "signup";
    $("#auth-pw").setAttribute("autocomplete", m === "signup" ? "new-password" : "current-password");
    $("#auth-note").textContent = m === "signup"
      ? "지금까지 저장한 알레르기 설정과 기록이 가입한 계정으로 그대로 이어져요."
      : "로그인하면 그 계정에 저장된 알레르기 설정을 불러와요. 이 기기에서 가입 전에 저장한 기록은 이어지지 않아요.";
    authMsg("");
  }
  // 가입 정보(닉네임·출생연도·알레르기·동의) 검사. 문제가 있으면 문자열(안내 문구)을 돌려준다.
  function collectSignup() {
    const nickname = $("#su-nick").value.trim();
    const by = $("#su-birth").value.trim();
    const year = new Date().getFullYear();
    if (!nickname) return "닉네임을 입력해 주세요.";
    if (by && !(+by >= 1900 && +by <= year)) return `출생연도는 1900~${year} 사이로 입력해 주세요.`;
    if (by && year - +by < 14) return "만 14세 미만은 가입할 수 없어요.";
    const need = ["su-age", "su-terms", "su-privacy", "su-health"].filter(id => !$("#" + id).checked);
    if (need.length) return `필수 동의 ${need.length}개에 더 체크해 주세요.`;
    const now = new Date().toISOString();
    return { profile: { nickname, birth_year: by ? +by : null, agreed_privacy_at: now, agreed_health_at: now,
                        agreed_terms_at: now, age_14_confirmed_at: now, terms_version: TERMS_VERSION },
             allergies: suDraft.slice() };
  }
  $("#btn-kakao").addEventListener("click", async () => {
    authMsg("카카오로 이동하고 있어요…", true);
    try { await cloud.kakao(); }
    catch (err) { console.warn("[ZeroLergy] 카카오 로그인 실패", err); authMsg(cloud.friendlyError(err)); }
  });
  function authMsg(t, ok) { const m = $("#auth-msg"); m.textContent = t; m.classList.toggle("ok", !!ok); }
  // 내 계정 > 닉네임 변경
  $("#acc-edit-nick").addEventListener("click", () => {
    $("#nick-input").value = profile && profile.nickname ? profile.nickname : "";
    $("#nick-form").hidden = false;
    $("#acc-edit-nick").hidden = true;
    $("#nick-msg").textContent = "";
    $("#nick-input").focus();
    $("#nick-input").select();
  });
  $("#nick-cancel").addEventListener("click", () => {
    $("#nick-form").hidden = true;
    $("#acc-edit-nick").hidden = false;
    $("#nick-msg").textContent = "";
  });
  $("#nick-form").addEventListener("submit", async e => {
    e.preventDefault();
    const nickname = $("#nick-input").value.trim();
    const msg = $("#nick-msg");
    msg.classList.remove("ok");
    if (!nickname) { msg.textContent = "닉네임을 입력해 주세요."; return; }
    const btn = $("#nick-form button[type=submit]"); btn.disabled = true;
    try {
      await cloud.updateNickname(nickname);
      profile = { ...(profile || {}), nickname };
      renderAccount();
      toast("닉네임을 바꿨어요");
    } catch (err) {
      console.warn("[ZeroLergy] 닉네임 변경 실패", err);
      msg.textContent = cloud.friendlyError(err);
    } finally { btn.disabled = false; }
  });
  $("#tab-signup").addEventListener("click", () => setAuthMode("signup"));
  $("#tab-signin").addEventListener("click", () => setAuthMode("signin"));

  // 로그인·회원가입 직후 알레르기 설정 맞추기: 계정에 있으면 그것을, 없으면 이 기기 값을 올린다
  function applyAllergies(list) {
    store.allergies = list;
    renderMyChips();
    if ($("#screen-search").classList.contains("active")) runSearch();
    if ($("#screen-result").classList.contains("active") && current) renderResult(current);
  }
  async function syncAllergiesAfterAuth() {
    const remote = await cloud.loadAllergies();
    if (remote) { store.allergies = remote; }
    else if (localStorage.getItem("zl_allergies")) { await cloud.saveAllergies(store.allergies); }
    renderMyChips();
  }

  $("#auth-form").addEventListener("submit", async e => {
    e.preventDefault();
    if (needsCompletion()) {
      const extra = collectSignup();
      if (typeof extra === "string") return authMsg(extra);
      const btn = $("#auth-submit"); btn.disabled = true; authMsg("저장하고 있어요…", true);
      try {
        await cloud.saveProfile(extra.profile);
        await cloud.saveAllergies(extra.allergies);
        profile = extra.profile;
        applyAllergies(extra.allergies);
        setSyncText();
        $("#sheet-login").hidden = true;
        toast(`가입했어요. ${extra.allergies.length ? `알레르기 ${extra.allergies.length}개로 판정해요` : "알레르기를 설정해 주세요"}`);
      } catch (err) { console.warn("[ZeroLergy] 가입 마무리 실패", err); authMsg(cloud.friendlyError(err)); }
      finally { btn.disabled = false; }
      return;
    }
    const email = $("#auth-email").value.trim(), pw = $("#auth-pw").value;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return authMsg("이메일 주소 형식을 확인해 주세요.");
    if (pw.length < 6) return authMsg("비밀번호는 6자 이상으로 정해주세요.");
    let extra = null;
    if (authMode === "signup") {
      extra = collectSignup();
      if (typeof extra === "string") return authMsg(extra);
    }
    const btn = $("#auth-submit"); btn.disabled = true; authMsg("처리 중이에요…", true);
    try {
      if (authMode === "signup") {
        const r = await cloud.signUp(email, pw, extra);
        // 가입 때 고른 알레르기를 바로 스캐너 판정 기준(내 알레르기)으로 씀
        applyAllergies(extra.allergies);
        profile = extra.profile;
        if (r === "done") { toast(`가입했어요. ${extra.allergies.length ? `알레르기 ${extra.allergies.length}개로 판정해요` : "알레르기를 설정해 주세요"}`); $("#sheet-login").hidden = true; }
        else toast("확인 메일을 보냈어요. 메일의 링크를 눌러주세요");
      } else {
        await cloud.signIn(email, pw);
        await syncAllergiesAfterAuth();
        await refreshProfile();
        localStorage.removeItem("zl_history");   // 이 기기의 임시 기록 목록은 새 계정과 섞지 않음
        toast("로그인했어요");
        $("#sheet-login").hidden = true;
      }
      $("#auth-pw").value = "";
      setSyncText();
    } catch (err) {
      console.warn("[ZeroLergy] 인증 실패", err);
      authMsg(cloud.friendlyError(err));
    } finally { btn.disabled = false; }
  });

  $("#pw-form").addEventListener("submit", async e => {
    e.preventDefault();
    const pw = $("#pw-new").value;
    if (pw.length < 6) { $("#pw-msg").textContent = "비밀번호는 6자 이상으로 정해주세요."; return; }
    try { await cloud.setPassword(pw); $("#pw-new").value = ""; toast("비밀번호를 저장했어요"); setSyncText(); }
    catch (err) { $("#pw-msg").textContent = cloud.friendlyError(err); }
  });

  // ---------- 회원 탈퇴 ----------
  $("#btn-withdraw").addEventListener("click", () => {
    $("#account-box").hidden = true;
    $("#withdraw-form").hidden = false;
    $("#withdraw-confirm").value = "";
    $("#withdraw-msg").textContent = "";
    $("#login-title").textContent = "회원 탈퇴";
    $("#login-state").textContent = `${cloud.email || "카카오로 가입한"} 계정을 삭제해요.`;
  });
  $("#btn-withdraw-cancel").addEventListener("click", renderAccount);
  $("#withdraw-form").addEventListener("submit", async e => {
    e.preventDefault();
    if ($("#withdraw-confirm").value.trim() !== "탈퇴") { $("#withdraw-msg").textContent = "‘탈퇴’라고 정확히 입력해 주세요."; return; }
    const btn = $("#btn-withdraw-go"); btn.disabled = true;
    $("#withdraw-msg").textContent = "삭제하고 있어요…";
    try {
      await cloud.deleteAccount();
      profile = null;
      ["zl_allergies", "zl_history"].forEach(k => localStorage.removeItem(k));
      renderMyChips();
      setSyncText();
      $("#sheet-login").hidden = true;
      toast("탈퇴가 완료됐어요. 그동안 이용해 주셔서 고마워요");
      openAllergy();
    } catch (err) {
      console.warn("[ZeroLergy] 탈퇴 실패", err);
      $("#withdraw-msg").textContent = "탈퇴하지 못했어요. 잠시 후 다시 시도해 주세요. (" + (err.message || err) + ")";
    } finally { btn.disabled = false; }
  });

  $("#btn-signout").addEventListener("click", async () => {
    if (!confirm("로그아웃할까요? 이 기기에 저장된 알레르기 설정도 지워져요. (계정에는 그대로 남아 있어요)")) return;
    await cloud.signOut();
    profile = null;
    localStorage.removeItem("zl_allergies");
    localStorage.removeItem("zl_history");
    renderMyChips();
    setSyncText();
    $("#sheet-login").hidden = true;
    toast("로그아웃했어요");
    openAllergy();
  });
  async function cloudSafe(task, failMsg) {
    if (!cloud.enabled) return false;
    try { await task(); return true; }
    catch (e) { console.warn("[ZeroLergy]", e); toast(failMsg); return false; }
  }
  async function startSync() {
    await cloud.init();
    setSyncText();
    await refreshProfile();
    if (cloud.oauthError) toast("카카오 로그인을 마치지 못했어요: " + cloud.oauthError);
    if (!cloud.enabled) return;
    try {
      const remote = await cloud.loadAllergies();
      const local = store.allergies;
      if (remote) {
        store.allergies = remote;           // 서버 값이 기준
        renderMyChips();
        $("#sheet-allergy").hidden = true;  // 처음 선택 창이 떠 있었다면 닫기
      } else if (localStorage.getItem("zl_allergies")) {
        await cloud.saveAllergies(local);   // 서버에 아직 없으면 이 기기 값을 올림
      }
    } catch (e) { console.warn("[ZeroLergy] 알레르기 불러오기 실패", e); }
  }
  let mode = "photo";
  const byBarcode = new Map();
  PRODUCTS.forEach(p => (p.bc || []).forEach(code => byBarcode.set(code, p)));
  PRODUCTS.forEach(p => { p._key = norm(p.n + " " + p.m); });

  // ---------- 화면 전환 ----------
  const stack = ["screen-home"];
  function show(id, push = true) {
    document.querySelectorAll(".screen").forEach(s => s.classList.toggle("active", s.id === id));
    if (push && stack[stack.length - 1] !== id) stack.push(id);
  }
  function back() {
    if (stack.length > 1) stack.pop();
    show(stack[stack.length - 1], false);
  }
  function goHome() { stack.length = 1; show("screen-home", false); }
  document.querySelectorAll("[data-back]").forEach(b => b.addEventListener("click", back));

  let toastTimer;
  function toast(msg) {
    const t = $("#toast");
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove("show"), 2600);
  }

  // ---------- 내 알레르기 ----------
  function renderMyChips() {
    const a = store.allergies;
    $("#my-chips").innerHTML = '<span class="label">내 알레르기</span>' +
      (a.length ? a.map(x => `<span class="chip">${esc(x)}</span>`).join("")
                : '<span class="chip neutral">설정해 주세요</span>');
  }
  let draft = [];
  function openAllergy() {
    draft = store.allergies.slice();
    $("#allergy-grid").innerHTML = allergenNames.map(n =>
      `<button type="button" aria-pressed="${draft.includes(n)}" data-name="${esc(n)}">${esc(n)}</button>`).join("");
    $("#sheet-allergy").hidden = false;
  }
  $("#allergy-grid").addEventListener("click", e => {
    const b = e.target.closest("button[data-name]");
    if (!b) return;
    const n = b.dataset.name;
    draft = draft.includes(n) ? draft.filter(x => x !== n) : draft.concat(n);
    b.setAttribute("aria-pressed", draft.includes(n));
  });
  $("#btn-allergy-save").addEventListener("click", () => {
    store.allergies = draft;
    cloudSafe(() => cloud.saveAllergies(draft), "서버 저장에 실패해서 이 기기에만 저장했어요");
    $("#sheet-allergy").hidden = true;
    renderMyChips();
    if ($("#screen-search").classList.contains("active")) runSearch();
    if ($("#screen-result").classList.contains("active") && current) renderResult(current);
    toast(draft.length ? `${draft.length}개 항목으로 판정해요` : "알레르기를 선택하지 않으면 모두 '확인 필요'로 나와요");
  });
  $("#btn-edit-allergy").addEventListener("click", openAllergy);
  document.querySelectorAll("[data-close]").forEach(b => b.addEventListener("click", () => { b.closest(".modal").hidden = true; }));
  $("#btn-login").addEventListener("click", () => { renderSignupAllergy(); renderAccount(); $("#sheet-login").hidden = false; });

  // ---------- 스캔 방식 ----------
  function setMode(m) {
    mode = m;
    $("#mode-photo").classList.toggle("on", m === "photo");
    $("#mode-barcode").classList.toggle("on", m === "barcode");
    $("#mode-photo").setAttribute("aria-pressed", m === "photo");
    $("#mode-barcode").setAttribute("aria-pressed", m === "barcode");
    $("#finder").className = "finder " + m;
    $("#hint").textContent = m === "photo" ? "제품 앞면이나 원재료 표시면을 틀 안에 맞춰 찍어주세요"
                                          : "바코드를 틀 안에 맞추면 자동으로 인식해요";
    $("#barcode-form").hidden = m !== "barcode";
    $("#name-form").hidden = m !== "photo";
    $("#btn-shutter").setAttribute("aria-label", m === "photo" ? "제품 촬영" : "바코드 스캔");
  }
  $("#mode-photo").addEventListener("click", () => setMode("photo"));
  $("#mode-barcode").addEventListener("click", () => setMode("barcode"));

  // ---------- 카메라 / 바코드 ----------
  const video = $("#camera");
  let detector = null, cameraOn = false, lastCode = "", imageCapture = null;
  async function startCamera() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return;
    try {
      const s = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment", width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
      // 글자 판독용: 가능하면 영상 한 장면 대신 카메라 원본 해상도 사진을 찍는다 (안드로이드 크롬)
      const track = s.getVideoTracks()[0];
      try { imageCapture = "ImageCapture" in window ? new window.ImageCapture(track) : null; } catch { imageCapture = null; }
      try { await track.applyConstraints({ advanced: [{ focusMode: "continuous" }] }); } catch { /* 지원 안 하면 무시 */ }
      video.srcObject = s;
      cameraOn = true;
      if ("BarcodeDetector" in window) {
        try {
          const ok = await window.BarcodeDetector.getSupportedFormats();
          if (ok.includes("ean_13")) detector = new window.BarcodeDetector({ formats: ["ean_13", "ean_8", "upc_a", "upc_e", "code_128"].filter(f => ok.includes(f)) });
        } catch { detector = null; }
      }
      // 아이폰(사파리·카카오톡 등)처럼 내장 인식기가 없으면 ZXing 으로 읽는다
      if (!detector) loadZxing().catch(e => console.warn("[ZeroLergy] ZXing 불러오기 실패", e));
      setInterval(autoDetect, 400);
    } catch { cameraOn = false; }
  }

  // ---------- ZXing (내장 바코드 인식기가 없는 브라우저용) ----------
  let zx = null, zxLoading = null;
  const ZXING_SRC = "https://cdn.jsdelivr.net/npm/@zxing/library@0.21.3/umd/index.min.js";
  function loadZxing() {
    if (zx) return Promise.resolve(zx);
    if (!zxLoading) {
      zxLoading = new Promise((ok, fail) => {
        const s = document.createElement("script");
        s.src = ZXING_SRC; s.onload = ok; s.onerror = () => fail(new Error("script load failed"));
        document.head.append(s);
      }).then(() => {
        const Z = window.ZXing;
        const reader = new Z.MultiFormatReader();
        const F = Z.BarcodeFormat;
        reader.setHints(new Map([
          [Z.DecodeHintType.POSSIBLE_FORMATS, [F.EAN_13, F.EAN_8, F.UPC_A, F.UPC_E, F.CODE_128]],
          [Z.DecodeHintType.TRY_HARDER, true]
        ]));
        zx = { Z, reader };
        return zx;
      }).catch(e => { zxLoading = null; throw e; });
    }
    return zxLoading;
  }
  const zxCanvas = document.createElement("canvas");
  const zxCtx = zxCanvas.getContext("2d", { willReadFrequently: true });
  // 영상 가운데를 잘라 흑백으로 바꾼 뒤 읽는다.
  // 가로 바코드: 가로로 넓은 영역 / 세로로 든 바코드: 세로로 긴 영역을 90도 돌려서 한 번 더.
  function zxGrab(sx, sy, sw, sh) {
    const s = Math.min(1, 1280 / Math.max(sw, sh));
    const w = Math.round(sw * s), h = Math.round(sh * s);
    zxCanvas.width = w; zxCanvas.height = h;
    zxCtx.drawImage(video, sx, sy, sw, sh, 0, 0, w, h);
    const px = zxCtx.getImageData(0, 0, w, h).data;
    const lum = new Uint8ClampedArray(w * h);
    for (let i = 0, j = 0; i < lum.length; i++, j += 4) lum[i] = (px[j] * 77 + px[j + 1] * 150 + px[j + 2] * 29) >> 8;
    return { lum, w, h };
  }
  function zxingDecode() {
    const { Z, reader } = zx;
    const vw = video.videoWidth, vh = video.videoHeight;
    if (!vw || !vh) return null;
    const tryRead = (data, ww, hh) => {
      try {
        return reader.decodeWithState(new Z.BinaryBitmap(new Z.HybridBinarizer(new Z.RGBLuminanceSource(data, ww, hh)))).getText();
      } catch { return null; }
    };
    const a = zxGrab(vw * 0.05, vh * 0.2, vw * 0.9, vh * 0.6);
    const hit = tryRead(a.lum, a.w, a.h);
    if (hit) return hit;
    const b = zxGrab(vw * 0.2, vh * 0.05, vw * 0.6, vh * 0.9);
    const rot = new Uint8ClampedArray(b.w * b.h);
    for (let y = 0; y < b.h; y++) for (let x = 0; x < b.w; x++) rot[x * b.h + (b.h - 1 - y)] = b.lum[y * b.w + x];
    return tryRead(rot, b.h, b.w);
  }

  async function detectOnce() {
    if (!cameraOn || video.readyState < 2) return null;
    if (detector) {
      try { const r = await detector.detect(video); return r.length ? r[0].rawValue : null; } catch { return null; }
    }
    if (zx) return zxingDecode();
    return null;
  }
  async function autoDetect() {
    if (mode !== "barcode" || !$("#screen-home").classList.contains("active")) return;
    const code = await detectOnce();
    if (code && code !== lastCode) { lastCode = code; lookupBarcode(code); setTimeout(() => { lastCode = ""; }, 4000); }
  }
  // ---------- 바코드 표 (data/bc/끝두자리.json, scripts/build_barcode_web.py 로 생성) ----------
  // 23만 개를 한 번에 받지 않고, 찍은 바코드 끝 두 자리에 해당하는 파일 하나만 받는다.
  const bcShards = new Map();
  let bcMeta = null;
  function loadShard(key) {
    if (!bcShards.has(key)) {
      const p = fetch(`data/bc/${key}.json`).then(r => { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); });
      p.catch(() => bcShards.delete(key));   // 실패하면 다음에 다시 시도
      bcShards.set(key, p);
    }
    return bcShards.get(key);
  }
  async function findBarcode(digits) {
    if (!bcMeta) bcMeta = fetch("data/bc/meta.json").then(r => r.json()).catch(() => ({ sources: {} }));
    const [shard, meta] = await Promise.all([loadShard(digits.slice(-2)), bcMeta]);
    const rec = shard[digits];
    if (!rec) return null;
    const names = meta.sources || {};
    return {
      id: rec.id, n: rec.n, m: rec.m, k: rec.k, a: rec.a || "", r: rec.r || "", img: rec.img,
      sizeName: rec.ns, ended: rec.end, barcode: digits,
      srcText: (rec.s || "").split("+").map(s => names[s] || s).join(" · "),
      fromTable: true
    };
  }
  // ---------- 식약처 회수·판매중지 (data/recall.json, scripts/build_recall_web.py 로 생성) ----------
  // 바코드나 품목보고번호가 정확히 같을 때만 안내한다 (이름만 비슷한 제품에는 경고하지 않음).
  const EMPTY_RECALL = { items: [], byBarcode: {}, byReport: {} };
  let recallData = null, recallLoading = null;
  function loadRecall() {
    if (recallData) return Promise.resolve(recallData);
    if (!recallLoading) {
      recallLoading = fetch("data/recall.json", { cache: "no-cache" })
        .then(r => { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
        .then(d => { recallData = d; return d; })
        .catch(e => { console.warn("[ZeroLergy] 회수 정보 불러오기 실패", e); recallLoading = null; return EMPTY_RECALL; });
    }
    return recallLoading;
  }
  function recallsFor(p) {
    const d = recallData;
    if (!d || p.ocr) return [];
    const idx = new Set([...(d.byBarcode[p.barcode] || []), ...(d.byReport[String(p.id || "").replace(/\D/g, "")] || [])]);
    return [...idx].map(i => d.items[i]);
  }
  function recallHtml(list) {
    if (!list.length) return "";
    return list.map(x => `
      <section class="recall" role="alert">
        <div class="recall-head">회수·판매중지 제품${x.grade ? ` · ${esc(x.grade)}` : ""}</div>
        <p><b>${esc(x.reason || "회수 사유 미기재")}</b></p>
        <dl>
          ${x.mfg ? `<dt>해당 제품</dt><dd>${esc(x.mfg)}${x.unit ? ` · ${esc(x.unit)}` : ""}</dd>` : ""}
          ${x.expiry ? `<dt>소비기한</dt><dd>${esc(x.expiry)}</dd>` : ""}
          ${x.method ? `<dt>회수 방법</dt><dd>${esc(x.method)}</dd>` : ""}
          <dt>공고일</dt><dd>${esc(x.date)} · ${esc(x.company)}</dd>
        </dl>
        <small>가지고 있는 제품의 제조일자·소비기한이 위와 같은지 포장지에서 확인하세요. 해당하면 먹지 말고 구입처에 반품하세요. · 출처: 식품의약품안전처 회수·판매중지 공고</small>
      </section>`).join("");
  }
  loadRecall().then(() => { if (current && $("#screen-result").classList.contains("active")) renderResult(current); });

  // 바코드는 13자리(EAN-13)가 기본. UPC-A(12자리)는 앞에 0을 붙인 13자리로도 찾아본다.
  let lookingUp = false;
  async function lookupBarcode(code) {
    const digits = String(code).replace(/\D/g, "");
    if (digits.length < 8) return toast("바코드 번호가 너무 짧아요. 8자리 이상 입력해 주세요.");
    const tries = digits.length === 12 ? [digits, "0" + digits] : [digits];
    for (const d of tries) {
      const p = byBarcode.get(d);
      if (p) return openResult({ ...p, barcode: d }, "바코드로 인식");
    }
    if (lookingUp) return;
    lookingUp = true;
    try {
      for (const d of tries) {
        const p = await findBarcode(d);
        if (p) return openResult(p, "바코드로 인식");
      }
      // 제품 표에는 없지만 회수 목록에 있는 바코드면 회수 정보로 결과 화면을 연다
      const rc = await loadRecall();
      for (const d of tries) {
        const hit = (rc.byBarcode[d] || []).map(i => rc.items[i])[0];
        if (hit) return openResult({ id: hit.report_no, n: hit.name, m: hit.company, k: hit.type, a: "", r: "",
          img: hit.img[0], barcode: d, fromTable: true, srcText: rc.source }, "바코드로 인식");
      }
      openNotFound(digits);
    } catch (e) {
      console.warn("[ZeroLergy] 바코드 표 불러오기 실패", e);
      toast("바코드 정보를 불러오지 못했어요. 인터넷 연결을 확인해 주세요.");
    } finally {
      lookingUp = false;
    }
  }
  $("#barcode-form").addEventListener("submit", e => {
    e.preventDefault();
    const v = $("#barcode-input").value.trim();
    if (v) lookupBarcode(v);
  });

  $("#btn-shutter").addEventListener("click", async () => {
    if (mode === "barcode") {
      const code = await detectOnce();
      if (code) return lookupBarcode(code);
      toast(detector || zx ? "바코드를 찾지 못했어요. 바코드를 틀 안에 크게 맞추거나 번호를 입력해 주세요."
        : zxLoading ? "바코드 인식기를 준비하고 있어요. 잠시 후 다시 눌러주세요."
        : !cameraOn ? "카메라를 쓸 수 없어요. 카메라 권한을 확인하거나 번호를 입력해 주세요."
        : "바코드 인식기를 불러오지 못했어요. 인터넷 연결을 확인하거나 번호를 입력해 주세요.");
      if (!detector && !zx && !zxLoading && cameraOn) loadZxing().catch(() => {});
      $("#barcode-input").focus();
    } else if (cameraOn && video.readyState >= 2) {
      if (imageCapture) {
        try {
          const blob = await imageCapture.takePhoto();
          const bmp = await createImageBitmap(blob);
          return runOcr(bmp);
        } catch (e) { console.warn("[ZeroLergy] 원본 사진 촬영 실패, 영상 장면 사용", e); }
      }
      const c = document.createElement("canvas");
      c.width = video.videoWidth; c.height = video.videoHeight;
      c.getContext("2d").drawImage(video, 0, 0);
      runOcr(c);
    } else {
      $("#album-input").click();   // 카메라가 없으면 사진 선택으로
    }
  });
  $("#album-input").addEventListener("change", e => {
    const f = e.target.files[0];
    e.target.value = "";
    if (!f) return;
    const img = new Image();
    img.onload = () => { runOcr(img); URL.revokeObjectURL(img.src); };
    img.onerror = () => toast("사진을 열 수 없어요. 다른 사진으로 시도해 주세요.");
    img.src = URL.createObjectURL(f);
  });

  // ---------- 사진 판독 (Tesseract.js OCR, 시험판) ----------
  // 글자 판독은 이 기기 안에서 하고, 사진은 '기록에 저장'을 누를 때만 내 계정 보관함에 올린다.
  let ocrWorker = null, ocrProgress = () => {}, ocrPhoto = "", ocrBusy = false;
  async function getWorker() {
    if (!window.Tesseract) throw new Error("tesseract.js 를 불러오지 못했어요");
    if (!ocrWorker) {
      ocrWorker = await window.Tesseract.createWorker("kor", 1, { logger: m => ocrProgress(m) });
    }
    return ocrWorker;
  }
  // 글자가 잘 보이도록 크기 맞추고 흑백 + 대비 강화
  function prepare(src) {
    const w0 = src.videoWidth || src.naturalWidth || src.width;
    const h0 = src.videoHeight || src.naturalHeight || src.height;
    const s = Math.min(2, 2400 / Math.max(w0, h0));   // 작은 사진은 최대 2배까지 키움
    const c = document.createElement("canvas");
    c.width = Math.round(w0 * s); c.height = Math.round(h0 * s);
    const ctx = c.getContext("2d");
    ctx.drawImage(src, 0, 0, c.width, c.height);
    const photo = c.toDataURL("image/jpeg", 0.7);
    const d = ctx.getImageData(0, 0, c.width, c.height), px = d.data;
    for (let i = 0; i < px.length; i += 4) {
      let g = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
      g = Math.max(0, Math.min(255, (g - 128) * 1.5 + 128));
      px[i] = px[i + 1] = px[i + 2] = g;
    }
    ctx.putImageData(d, 0, 0);
    return { canvas: c, photo };
  }
  const STEP = { "loading tesseract core": "판독 엔진 불러오는 중", "initializing tesseract": "판독 엔진 준비 중",
    "loading language traineddata": "한국어 글자 데이터 받는 중", "initializing api": "판독 준비 중", "recognizing text": "글자 읽는 중" };

  async function runOcr(src) {
    if (ocrBusy) return;
    ocrBusy = true;
    const { canvas, photo } = prepare(src);
    ocrPhoto = photo;
    $("#ocr-img").src = photo;
    $("#ocr-progress").hidden = false;
    $("#ocr-edit").hidden = true;
    $("#ocr-warn").hidden = true;
    $("#btn-ocr-judge").disabled = true;
    $("#ocr-bar").value = 0;
    $("#ocr-status").textContent = "글자를 읽을 준비를 하고 있어요";
    show("screen-ocr");
    ocrProgress = m => {
      $("#ocr-status").textContent = (STEP[m.status] || m.status) + (m.progress ? ` ${Math.round(m.progress * 100)}%` : "");
      $("#ocr-bar").value = m.progress || 0;
    };
    try {
      const w = await getWorker();
      const { data } = await w.recognize(canvas);
      const text = cleanOcr(data.text);
      const hangul = (text.match(/[가-힣]/g) || []).length;
      $("#ocr-text").value = text;
      $("#ocr-progress").hidden = true;
      $("#ocr-edit").hidden = false;
      updateJudgeButton();
      const warn = [];
      if (hangul < MIN_HANGUL) warn.push("읽어낸 한글이 거의 없어서 판정하지 않았어요. 원재료명·알레르기 표시면을 화면 가득, 반사 없이 밝게 다시 찍어주세요. 글자를 직접 고쳐 넣어도 돼요.");
      else if (data.confidence < 60) warn.push(`판독 신뢰도가 낮아요 (${Math.round(data.confidence)}점). 글자를 포장지와 꼭 비교하거나 다시 찍어주세요.`);
      if (hangul >= MIN_HANGUL && !/원재료|알레르기|알러지|함유/.test(squeeze(text))) warn.push("‘원재료명’이나 ‘알레르기’ 글자를 찾지 못했어요. 표시면이 맞는지 확인해 주세요.");
      if (warn.length) { $("#ocr-warn").innerHTML = warn.map(esc).join("<br>"); $("#ocr-warn").hidden = false; }
    } catch (e) {
      console.warn("[ZeroLergy] OCR 실패", e);
      $("#ocr-status").textContent = "글자를 읽지 못했어요. 인터넷 연결을 확인하고 다시 시도해 주세요.";
    } finally {
      ocrBusy = false;
    }
  }
  // OCR 결과 다듬기: 여러 칸 공백·빈 줄 정리
  function cleanOcr(t) {
    return String(t || "").replace(/[ \t]{2,}/g, " ").replace(/\n{3,}/g, "\n\n").trim();
  }
  // OCR은 '우 유'처럼 한글 사이에 공백을 넣기도 해서, 판정용 글자는 한글 사이 공백을 없앤다
  const squeeze = s => s.replace(/([가-힣])[ \t]+(?=[가-힣])/g, "$1");
  // 알레르기 표시 문장과 전체 원재료 텍스트로 나누기
  // 포장지의 줄바꿈은 문장과 상관없이 생기므로, 한 줄로 이은 뒤
  // 문장 끝(.)과 항목 시작어(원재료명, 알레르기, 이 제품은 …) 기준으로 다시 나눈다.
  // 판정 엔진은 이 단위로 '같은 제조시설' 문장을 원재료와 구분한다.
  function sentences(text) {
    const one = squeeze(text.replace(/\s*\n\s*/g, " "));
    return one
      .replace(/\s*(원재료명|알레르기|알러지|이제품은|본제품은|이 제품은|본 제품은|제품명|영양정보|내용량|소비기한|유통기한)/g, "\n$1")
      .split(/\n|(?<=[.。])\s+/).map(s => s.trim()).filter(Boolean);
  }
  function splitLabel(text) {
    const parts = sentences(text);
    const label = parts.filter(l => /알레르기|알러지|함유|혼입|제조시설|같은시설|같은공장/.test(l.replace(/\s/g, ""))).join("\n");
    return { a: label, r: parts.join("\n") };
  }
  // 한글을 거의 못 읽었으면 판정하지 않는다 (엉뚱한 글자로 '해당 없음'이 나오는 것을 막기 위해).
  // 사용자가 포장지를 보고 글자를 직접 고쳐 넣으면 다시 판정할 수 있다.
  const MIN_HANGUL = 15;
  function updateJudgeButton() {
    const n = ($("#ocr-text").value.match(/[가-힣]/g) || []).length;
    const ok = n >= MIN_HANGUL;
    $("#btn-ocr-judge").disabled = !ok;
    $("#btn-ocr-judge").textContent = ok ? "이 내용으로 판정" : "글자가 부족해 판정할 수 없어요";
  }
  $("#ocr-text").addEventListener("input", updateJudgeButton);
  $("#btn-ocr-retake").addEventListener("click", () => {
    if (cameraOn) { goHome(); setMode("photo"); } else $("#album-input").click();
  });
  $("#btn-ocr-judge").addEventListener("click", () => {
    const text = $("#ocr-text").value.trim();
    if (!text) return toast("판정할 글자가 없어요. 다시 찍어주세요.");
    const { a, r } = splitLabel(text);
    openResult({ id: "사진 판독", n: "사진으로 읽은 제품", m: "", k: "포장지 사진", a, r, img: ocrPhoto, ocr: true }, "사진 판독(OCR)");
  });

  // ---------- 검색 ----------
  function openSearch() { show("screen-search"); setTimeout(() => $("#search-input").focus(), 50); runSearch(); }
  $("#btn-open-search").addEventListener("click", openSearch);
  // 제품 탭의 이름 입력칸: 입력한 이름으로 검색 화면을 열어요
  $("#name-form").addEventListener("submit", e => {
    e.preventDefault();
    $("#search-input").value = $("#name-input").value.trim();
    $("#name-input").blur();
    openSearch();
  });

  const BADGE = { "위험": "b-danger", "확인 필요": "b-warn", "표시상 해당 없음": "b-none" };
  let searchTimer;
  $("#search-input").addEventListener("input", () => { clearTimeout(searchTimer); searchTimer = setTimeout(runSearch, 180); });
  let lastResults = [];
  function runSearch() {
    const q = norm($("#search-input").value);
    const list = $("#search-list");
    if (!q) {
      $("#search-summary").textContent = `${(META.count || PRODUCTS.length).toLocaleString()}개 제품에서 검색해요 · ${META.collected || ""} 수집`;
      list.innerHTML = "";
      return;
    }
    const hits = PRODUCTS.filter(p => p._key.includes(q));
    lastResults = hits.slice(0, 50);
    $("#search-summary").textContent = hits.length ? `검색 결과 ${hits.length.toLocaleString()}개${hits.length > 50 ? " · 상위 50개 표시" : ""}` : "검색 결과가 없어요. 다른 이름으로 찾아보세요.";
    const sel = store.allergies;
    if (!hits.length) {
      list.innerHTML = `<li class="card cta req"><b>찾는 제품이 없나요?</b>
        <span>포장지 사진을 보내주시면 확인 후 등록해 드려요.</span>
        <button class="btn dark" id="btn-search-request">제품 등록 요청</button></li>`;
      $("#btn-search-request").addEventListener("click", () => openRequest({ name: $("#search-input").value.trim() }));
      return;
    }
    list.innerHTML = lastResults.map((p, i) => {
      const st = analyze(p.a, p.r, sel).status;
      return `<li><button class="item" data-i="${i}">
        ${p.img ? `<img class="thumb" src="${esc(p.img)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.style.visibility='hidden'">` : '<span class="thumb"></span>'}
        <span class="item-txt"><span class="item-name">${esc(p.n)}</span><span class="item-sub">${esc(makerName(p.m))} · ${esc(p.k)}</span></span>
        <span class="badge ${BADGE[st]}">${esc(st)}</span></button></li>`;
    }).join("");
  }
  $("#search-list").addEventListener("click", e => {
    const b = e.target.closest("button[data-i]");
    if (b) openResult(lastResults[+b.dataset.i], "검색으로 찾음");
  });

  // ---------- 결과 ----------
  let current = null, currentHow = "";
  function openResult(p, how) { current = p; currentHow = how; renderResult(p); show("screen-result"); $("#result-body").scrollTop = 0; }

  function highlight(text, strongWords, weakWords) {
    let html = esc(text);
    const all = strongWords.map(w => [w, ""]).concat(weakWords.map(w => [w, "weak"])).sort((a, b) => b[0].length - a[0].length);
    if (!all.length) return html;
    const cls = Object.fromEntries(all.map(([w, c]) => [w, c]));
    const re = new RegExp(all.map(([w]) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"), "g");
    return html.replace(re, m => `<mark class="${cls[m]}">${m}</mark>`);
  }

  const ICON = {
    "위험": '<svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l10 18H2z"/><line x1="12" y1="10" x2="12" y2="14"/><line x1="12" y1="17.5" x2="12" y2="17.6"/></svg>',
    "확인 필요": '<svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .9-1 1.6v.4"/><line x1="12" y1="17" x2="12" y2="17.1"/></svg>',
    "표시상 해당 없음": '<svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="3" width="16" height="18" rx="2"/><line x1="8" y1="8" x2="16" y2="8"/><line x1="8" y1="12" x2="16" y2="12"/><line x1="8" y1="16" x2="12" y2="16"/></svg>'
  };
  const VCLASS = { "위험": "v-danger", "확인 필요": "v-warn", "표시상 해당 없음": "v-none" };

  function renderResult(p) {
    const sel = store.allergies;
    const res = analyze(p.a, p.r, sel);
    const per = res.perAllergen;
    const danger = Object.keys(per).filter(k => per[k].status === "위험");
    const strongW = [], weakW = [];
    Object.values(per).forEach(v => (v.status === "위험" ? strongW : weakW).push(...v.words));

    let msg;
    if (!sel.length) msg = "내 알레르기를 먼저 설정해 주세요. 설정한 항목으로 판정해요.";
    else if (p.fromTable && !p.r && res.status !== "위험")
      msg = "제품은 찾았지만 <b>원재료 정보가 아직 없어요.</b> 포장지를 확인하거나 원재료 표시면을 찍어주세요.";
    else if (p.fromTable && !p.a && res.status === "확인 필요" && !Object.values(per).some(v => v.words.length))
      msg = "이 제품은 공공데이터에 <b>알레르기 표시가 없어</b> 원재료로만 확인했어요. 원재료에서 확실한 표현은 찾지 못했지만, 포장지 표시를 꼭 확인해 주세요.";
    else if (res.status === "위험") msg = `내 알레르기 중 <b>${esc(danger.join(", "))}</b>${iga(danger[danger.length - 1])} 발견됐어요.`;
    else if (res.status === "확인 필요" && p.ocr && res.labelUnknown && !Object.values(per).some(v => v.words.length))
      msg = "사진에서 알레르기 표시 문구를 찾지 못했어요. 표시면 전체가 나오게 다시 찍거나 포장지를 직접 확인해 주세요.";
    else if (res.status === "확인 필요") msg = res.labelUnknown && !p.ocr
      ? "이 제품은 알레르기 표시가 <b>‘알수없음’</b>이에요. 원재료에서 확실한 표현은 찾지 못했지만, 표시로는 확인할 수 없어요."
      : "원료가 분명하지 않은 표현이 있어 포장지 확인이 필요해요.";
    else msg = p.ocr
      ? `사진에서 읽은 글자에서 내 알레르기 ${sel.length}개를 찾지 못했어요. 글자를 잘못 읽었을 수 있으니 포장지와 꼭 비교해 주세요.`
      : `알레르기 표시와 원재료에서 내 알레르기 ${sel.length}개를 찾지 못했어요. 안전을 보장하는 결과는 아니에요.`;

    const rows = sel.map(n => {
      const v = per[n];
      const words = v.words.length ? ` (${esc(v.words.join(", "))})` : "";
      return `<div class="row"><div><b>${esc(n)}</b><small>${esc(v.reason)}${words}</small></div>
        <span class="badge ${BADGE[v.status]}">${esc(v.status)}</span></div>`;
    }).join("");

    const mismatch = danger.filter(n => per[n].inRaw && !per[n].inLabel);
    const mmWords = mismatch.flatMap(n => per[n].words);
    const callout = mismatch.length && !res.labelUnknown && !p.ocr
      ? `<div class="callout">알레르기 표시에는 없지만 원재료에 <b>${esc(mmWords.join(", "))}</b>${iga(mmWords[mmWords.length - 1])} 들어 있어요. 표시만 보면 놓칠 수 있는 제품이에요.</div>` : "";
    const ocrNote = p.ocr
      ? `<div class="callout">사진 판독(시험판) 결과예요. 글자를 잘못 읽으면 판정도 틀릴 수 있어요. 아래 글자를 포장지와 비교해 주세요.</div>`
      : p.ended
        ? `<div class="callout">이 바코드는 공공데이터에 <b>생산 종료(또는 폐업)</b>로 등록된 제품이에요${/^\d{8}$/.test(p.ended) ? ` (${p.ended.slice(0, 4)}.${p.ended.slice(4, 6)}.${p.ended.slice(6)})` : ""}. 지금 포장지와 원재료가 다를 수 있어요.</div>` : "";

    const noRaw = p.fromTable && !p.r && !p.ocr;
    const reqCta = noRaw
      ? `<div class="card cta"><b>원재료 정보를 등록해 드릴게요</b>
         <span>포장지 앞면과 원재료·알레르기 표시면 사진을 보내주시면 확인 후 등록해 드려요.</span>
         <button class="btn dark" id="btn-cta-request">원재료 등록 요청</button></div>` : "";
    const cta = res.status === "확인 필요" && !p.ocr
      ? `<div class="card cta"><b>포장지로 직접 확인해 보세요</b>
         <span>포장지의 원재료·알레르기 표시면을 찍으면 사진에서 글자를 읽어 다시 판정해요.</span>
         <button class="btn dark" id="btn-cta-photo">표시면 촬영하러 가기</button></div>` : "";
    const maker = makerName(p.m);
    const source = p.ocr
      ? "출처: 직접 찍은 포장지 사진을 이 기기에서 글자 판독(OCR)한 결과 · " +
        (cloud.enabled ? "‘기록에 저장’을 누르면 사진도 내 계정에만 저장돼요" : "사진은 서버로 보내지 않아요")
      : p.fromTable
        ? `출처: ${p.srcText} · 바코드 ${p.barcode}${p.id ? ` · 품목제조보고번호 ${p.id}` : ""}`
        : `출처: ${META.source || ""} · 품목제조보고번호 ${p.id} · ${META.collected || ""} 수집`;

    $("#result-body").innerHTML = `
      <section class="card prod">
        ${p.img ? `<img src="${esc(p.img)}" alt="${esc(p.n)} 제품 사진" referrerpolicy="no-referrer" onerror="this.replaceWith(Object.assign(document.createElement('span'),{className:'ph'}))">` : '<span class="ph"></span>'}
        <div><h1>${esc(p.n)}</h1>${p.sizeName ? `<div class="sub">${esc(p.sizeName)}</div>` : ""}<div class="sub">${p.ocr ? esc(p.k) : `${esc(maker)}${p.k ? ` · ${esc(p.k)}` : ""}`}</div><div class="sub" style="font-size:12px;color:var(--muted)">${esc(currentHow)}${p.ocr ? "" : p.fromTable ? " · 공공데이터" : " · HACCP 데이터"}</div></div>
      </section>
      ${recallHtml(recallsFor(p))}
      <section class="verdict ${VCLASS[res.status]}"><div class="head">${ICON[res.status]}<span>${esc(res.status)}</span></div><p>${msg}</p></section>
      <button type="button" class="share-kakao" id="btn-share-kakao">
        <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24"><path fill="#000" d="M12 3C6.5 3 2 6.6 2 11c0 2.8 1.9 5.3 4.7 6.7l-1 3.6c-.1.3.3.6.6.4l4.3-2.8c.5.1.9.1 1.4.1 5.5 0 10-3.6 10-8S17.5 3 12 3z"/></svg>
        카카오톡으로 공유
      </button>
      ${rows ? `<section class="card rows">${rows}</section>` : ""}
      ${ocrNote}${callout}${reqCta}${cta}
      <section class="card">
        <div class="sec-label">${p.ocr ? "사진에서 읽은 글자" : "원재료명"}</div>
        <p class="raw" style="white-space:pre-line">${highlight(p.r || "정보 없음", strongW, weakW)}</p>
        <div class="sec-label">알레르기 표시${p.ocr ? " (읽은 글자 중 해당 문장)" : ""}</div>
        <p class="raw" style="white-space:pre-line">${esc(p.a || (p.ocr ? "찾지 못함" : "정보 없음"))}</p>
        <p class="source">${esc(source)}</p>
        ${p.ocr || noRaw ? "" : '<button type="button" class="info-link" id="btn-wrong-info">포장지와 정보가 달라요 · 수정 요청</button>'}
      </section>
      <p class="fine">‘표시상 해당 없음’은 안전하다는 뜻이 아니에요. 제조시설 혼입이나 표시 변경이 있을 수 있으니 최종 확인은 포장지로 해주세요.</p>`;
    const c = $("#btn-cta-photo");
    if (c) c.addEventListener("click", () => { goHome(); setMode("photo"); });
    $("#btn-share-kakao").addEventListener("click", shareCurrent);
    const fromProduct = kind => openRequest({ barcode: p.barcode || "", name: p.n, company: makerName(p.m),
      report: /^\d{6,20}$/.test(p.id || "") ? p.id : "", kind });
    const r1 = $("#btn-cta-request"), r2 = $("#btn-wrong-info");
    if (r1) r1.addEventListener("click", () => fromProduct("원재료 정보 없음"));
    if (r2) r2.addEventListener("click", () => fromProduct("정보가 달라요"));
  }

  // ---------- 제품 등록 요청 ----------
  // 바코드를 못 찾았을 때 안내
  let nfBarcode = "";
  function openNotFound(digits) {
    nfBarcode = digits;
    $("#nf-sub").innerHTML = `바코드 <b>${esc(digits)}</b>는 아직 데이터에 없어요. 포장지 사진을 보내주시면 확인 후 등록해 드려요. 지금 바로 확인하려면 원재료·알레르기 표시면을 찍어주세요.`;
    $("#sheet-notfound").hidden = false;
  }
  $("#btn-nf-request").addEventListener("click", () => { $("#sheet-notfound").hidden = true; openRequest({ barcode: nfBarcode }); });
  $("#btn-nf-photo").addEventListener("click", () => { $("#sheet-notfound").hidden = true; goHome(); setMode("photo"); });

  const reqPhotos = {};   // tag → Blob (줄인 JPEG)
  const REQ_STATUS = { "접수": "b-none", "검토 중": "b-warn", "등록 완료": "b-ok", "반려": "b-danger" };
  function openRequest(pre = {}) {
    $("#req-form").reset();
    for (const k of Object.keys(reqPhotos)) delete reqPhotos[k];
    document.querySelectorAll(".req-shot").forEach(l => { l.classList.remove("has", "missing"); l.querySelector(".req-ph").style.backgroundImage = ""; });
    document.querySelectorAll(".req-fields .bad").forEach(i => i.classList.remove("bad"));
    $("#req-barcode").value = pre.barcode || "";
    $("#req-name").value = pre.name || "";
    $("#req-company").value = pre.company || "";
    $("#req-report").value = pre.report || "";
    $("#req-kind").value = pre.kind || "새 제품";
    $("#req-intro").textContent = pre.kind === "원재료 정보 없음"
      ? "이 제품은 원재료 정보가 아직 없어요. 포장지 사진을 보내주시면 확인 후 등록해 드려요."
      : pre.kind === "정보가 달라요"
        ? "포장지와 다른 부분을 알려주세요. 지금 포장지 사진을 함께 보내주시면 확인 후 고쳐드려요."
        : "포장지 사진을 보내주시면 확인 후 원재료·알레르기 정보를 등록해 드려요.";
    show("screen-request");
    $("#screen-request .result-body").scrollTop = 0;
    loadMyRequests();
  }

  // 사진을 긴 변 1600px JPEG 로 줄인다 (보관함 한도 5MB, 업로드 시간 단축)
  async function shrinkPhoto(file, max = 1600) {
    let img;
    try { img = await createImageBitmap(file); }
    catch {
      img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = URL.createObjectURL(file); });
    }
    const w = img.width, h = img.height, k = Math.min(1, max / Math.max(w, h));
    const c = document.createElement("canvas");
    c.width = Math.round(w * k); c.height = Math.round(h * k);
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    return new Promise(ok => c.toBlob(ok, "image/jpeg", 0.85));
  }
  document.querySelectorAll(".req-shot input").forEach(inp => inp.addEventListener("change", async () => {
    const file = inp.files && inp.files[0];
    const box = inp.closest(".req-shot");
    if (!file) return;
    try {
      const blob = await shrinkPhoto(file);
      reqPhotos[box.dataset.tag] = blob;
      box.querySelector(".req-ph").style.backgroundImage = `url(${URL.createObjectURL(blob)})`;
      box.classList.add("has"); box.classList.remove("missing");
    } catch {
      toast("사진을 열지 못했어요. 다른 사진으로 다시 골라주세요.");
    }
    inp.value = "";
  }));

  let sendingReq = false;
  $("#req-form").addEventListener("submit", async e => {
    e.preventDefault();
    if (sendingReq) return;
    const val = id => $(id).value.trim();
    const bc = val("#req-barcode").replace(/\D/g, ""), rpt = val("#req-report").replace(/\D/g, "");
    const bad = [];
    document.querySelectorAll(".req-fields .bad").forEach(i => i.classList.remove("bad"));
    if (!val("#req-name")) { $("#req-name").classList.add("bad"); bad.push("제품명"); }
    if (bc && !/^\d{8,14}$/.test(bc)) { $("#req-barcode").classList.add("bad"); bad.push("바코드 번호(8~14자리)"); }
    if (rpt && !/^\d{6,20}$/.test(rpt)) { $("#req-report").classList.add("bad"); bad.push("품목보고번호"); }
    for (const tag of ["front", "label"]) {
      if (!reqPhotos[tag]) { document.querySelector(`.req-shot[data-tag="${tag}"]`).classList.add("missing"); bad.push(tag === "front" ? "앞면 사진" : "표시면 사진"); }
    }
    if (bad.length) return toast(`${bad.join(", ")}을(를) 확인해 주세요.`);
    if (!cloud.enabled) return toast("서버에 연결되지 않아 지금은 요청을 보낼 수 없어요. 인터넷 연결을 확인해 주세요.");
    sendingReq = true;
    const btn = $("#btn-req-send");
    btn.disabled = true; btn.textContent = "보내는 중…";
    try {
      await cloud.submitRequest({
        barcode: bc || null, product_name: val("#req-name"), company: val("#req-company") || null,
        report_no: rpt || null, kind: $("#req-kind").value, memo: val("#req-memo") || null
      }, Object.entries(reqPhotos).map(([tag, blob]) => ({ tag, blob })));
      toast("요청을 보냈어요. 확인 후 등록되면 ‘내가 보낸 요청’에 표시돼요.");
      openRequest();
      $("#req-mine").scrollIntoView({ behavior: "smooth", block: "start" });
    } catch (err) {
      console.warn("[ZeroLergy] 등록 요청 실패", err);
      const m = String(err && (err.message || err.code) || "");
      toast(/요청 수를 넘었/.test(m) ? "오늘은 요청을 더 보낼 수 없어요. 내일 다시 보내주세요."
        : /PGRST205|42P01|Bucket not found|does not exist|schema cache/i.test(m) ? "등록 요청 기능을 준비하고 있어요. 잠시 후 다시 시도해 주세요."
        : "요청을 보내지 못했어요. 인터넷 연결을 확인하고 다시 시도해 주세요.");
    } finally {
      sendingReq = false;
      btn.disabled = false; btn.textContent = "요청 보내기";
    }
  });

  async function loadMyRequests() {
    const box = $("#req-mine");
    box.hidden = true;
    if (!cloud.enabled) return;
    try {
      const rows = await cloud.listRequests();
      if (!rows.length) return;
      $("#req-list").innerHTML = rows.map(r => `<li><div><b>${esc(r.product_name)}</b>
        <small>${esc(r.kind)}${r.barcode ? ` · ${esc(r.barcode)}` : ""} · ${esc(r.created_at.slice(0, 10))}</small>
        ${r.admin_note ? `<small>${esc(r.admin_note)}</small>` : ""}</div>
        <span class="badge ${REQ_STATUS[r.status] || "b-none"}">${esc(r.status)}</span></li>`).join("");
      box.hidden = false;
    } catch (e) { console.warn("[ZeroLergy] 요청 목록 불러오기 실패", e); }
  }
  $("#btn-rescan").addEventListener("click", goHome);
  $("#btn-save").addEventListener("click", async () => {
    if (!current) return;
    const sel = store.allergies;
    const savedStatus = analyze(current.a, current.r, sel).status;
    store.addHistory({ id: current.id, n: current.n, m: current.ocr ? "" : makerName(current.m),
      barcode: current.barcode || "", status: savedStatus, ocr: !!current.ocr });
    if (!cloud.enabled) return toast("기록에 저장했어요 (이 기기)");
    const saved = current, btn = $("#btn-save");
    btn.disabled = true;
    try {
      // 사진 판독 기록이면 포장지 사진과 읽은 글자도 함께 저장
      let photoPath = null, photoFailed = false;
      if (saved.ocr && saved.img) {
        try { photoPath = await cloud.uploadPhoto(saved.img); }
        catch (e) { console.warn("[ZeroLergy] 사진 업로드 실패", e); photoFailed = true; }
      }
      const ok = await cloudSafe(() => cloud.addHistory({
        product_id: saved.id,
        product_name: saved.n,
        status: savedStatus,
        allergies: sel,
        barcode: saved.barcode || null,
        scanned_via: currentHow,
        ocr_text: saved.ocr ? saved.r : null,
        photo_path: photoPath
      }), "서버 저장에 실패해서 이 기기에만 저장했어요");
      if (ok) toast(photoFailed ? "기록은 저장했지만 사진은 올리지 못했어요" : "기록에 저장했어요");
    } finally {
      btn.disabled = false;
    }
  });

  // ---------- 결과 공유 (카카오톡) ----------
  // 받은 사람은 링크를 열면 같은 제품의 결과를 '자기 알레르기' 기준으로 다시 봐요.
  const KAKAO_KEY = window.ZL_KAKAO_JS_KEY || "";
  if (KAKAO_KEY) {
    const s = document.createElement("script");
    s.src = "https://t1.kakaocdn.net/kakao_js_sdk/2.7.4/kakao.min.js";
    s.crossOrigin = "anonymous";
    s.onload = () => { try { if (!Kakao.isInitialized()) Kakao.init(KAKAO_KEY); } catch (e) { console.warn("[ZeroLergy] 카카오 SDK 준비 실패", e); } };
    document.head.appendChild(s);
  }
  const siteUrl = () => location.origin + location.pathname;
  function shareLink(p) {
    if (p.ocr) return siteUrl();   // 사진 판독 결과는 링크로 다시 열 수 없어요
    if (p.barcode) return `${siteUrl()}?bc=${encodeURIComponent(p.barcode)}`;
    if (p.id && PRODUCTS.some(x => x.id === p.id)) return `${siteUrl()}?p=${encodeURIComponent(p.id)}`;
    return siteUrl();
  }
  function shareText(p) {
    const sel = store.allergies;
    const res = analyze(p.a, p.r, sel);
    const danger = Object.keys(res.perAllergen).filter(k => res.perAllergen[k].status === "위험");
    const maker = p.ocr ? "" : makerName(p.m);
    let line;
    if (!sel.length) line = "알레르기를 설정하지 않고 본 결과예요.";
    else if (res.status === "위험") line = `내 알레르기 중 ${danger.join(", ")} 발견 → 위험`;
    else line = `내 알레르기(${sel.join(", ")}) 기준 → ${res.status}`;
    return `[ZeroLergy] ${p.n}${maker ? ` (${maker})` : ""}\n${line}\n※ 표시 정보 기준이에요. 최종 확인은 포장지로 해주세요.`;
  }
  async function copyText(t) {
    try { await navigator.clipboard.writeText(t); return true; }
    catch {
      const ta = Object.assign(document.createElement("textarea"), { value: t });
      document.body.appendChild(ta); ta.select();
      const ok = document.execCommand("copy"); ta.remove(); return ok;
    }
  }
  $("#btn-share").addEventListener("click", shareCurrent);
  async function shareCurrent() {
    if (!current) return;
    const text = shareText(current), url = shareLink(current);
    // 1) 카카오톡 공유 (JavaScript 키가 있을 때)
    if (KAKAO_KEY && window.Kakao && Kakao.isInitialized && Kakao.isInitialized()) {
      try {
        Kakao.Share.sendDefault({
          objectType: "text",
          text: text.slice(0, 200),
          link: { mobileWebUrl: url, webUrl: url },
          buttonTitle: "내 알레르기로 확인하기"
        });
        return;
      } catch (e) { console.warn("[ZeroLergy] 카카오톡 공유 실패", e); }
    }
    // 2) 휴대폰 기본 공유 창 (카카오톡·문자 등을 고를 수 있어요)
    if (navigator.share) {
      try { await navigator.share({ title: "ZeroLergy 결과", text, url }); return; }
      catch (e) { if (e && e.name === "AbortError") return; }
    }
    // 3) 링크 복사
    toast(await copyText(`${text}\n${url}`) ? "공유할 내용을 복사했어요. 카카오톡에 붙여넣어 보내세요" : "공유하지 못했어요");
  }

  // ---------- 내 기록 ----------
  // '기록에 저장'을 누른 것만 보여요. 회원·임시 계정은 서버 기록, 서버 연결이 안 되면 이 기기 기록.
  let histItems = [], histFromCloud = false;
  const fmtTime = d => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  function dayLabel(d) {
    const t = new Date(); t.setHours(0, 0, 0, 0);
    const x = new Date(d); x.setHours(0, 0, 0, 0);
    const diff = Math.round((t - x) / 86400000);
    return diff === 0 ? "오늘" : diff === 1 ? "어제" : `${d.getFullYear()}.${d.getMonth() + 1}.${d.getDate()}`;
  }
  async function openHistory() {
    show("screen-history");
    $("#hist-summary").textContent = "불러오는 중이에요…";
    $("#hist-list").innerHTML = "";
    histFromCloud = false;
    let rows = null;
    if (cloud.enabled) {
      try { rows = await cloud.listHistory(100); histFromCloud = true; }
      catch (e) { console.warn("[ZeroLergy] 기록 불러오기 실패", e); toast("서버 기록을 불러오지 못해 이 기기 기록을 보여드려요"); }
    }
    histItems = histFromCloud
      ? rows.map(r => ({ cloudId: r.id, id: r.product_id, n: r.product_name, status: r.status, barcode: r.barcode || "",
          ocr: !!r.ocr_text || r.product_id === "사진 판독", ocrText: r.ocr_text, photo: r.photo_path, at: r.created_at }))
      : store.history.map(h => ({ ...h, n: h.n || (PRODUCTS.find(p => p.id === h.id) || {}).n || h.id }));
    renderHistory();
  }
  function renderHistory() {
    const list = $("#hist-list");
    $("#btn-hist-clear").hidden = !histItems.length;
    if (!histItems.length) {
      $("#hist-summary").textContent = "";
      list.innerHTML = `<div class="hist-empty"><b>저장한 기록이 없어요</b>
        <span>제품 결과 화면에서 ‘기록에 저장’을 누르면<br>여기에서 다시 볼 수 있어요.</span></div>`;
      return;
    }
    const sel = store.allergies;
    $("#hist-summary").textContent = `${histItems.length}개 · 지금 내 알레르기 기준으로 다시 판정해서 보여드려요`;
    let lastDay = "";
    list.innerHTML = histItems.map((h, i) => {
      const d = new Date(h.at), day = dayLabel(d);
      const head = day !== lastDay ? `<div class="hist-day">${esc(day)}</div>` : "";
      lastDay = day;
      const prod = !h.ocr && PRODUCTS.find(p => p.id === h.id);
      const now = prod ? analyze(prod.a, prod.r, sel).status : null;
      const st = now || h.status;
      const changed = now && h.status && now !== h.status ? ` · 저장 당시 <b>${esc(h.status)}</b>` : "";
      const maker = prod ? makerName(prod.m) : h.m || "";
      const sub = h.ocr ? "사진 판독" : maker;
      return `${head}<div class="hist-row">
        <button class="item" data-h="${i}">
          ${prod && prod.img ? `<img class="thumb" src="${esc(prod.img)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.style.visibility='hidden'">` : '<span class="thumb"></span>'}
          <span class="item-txt"><span class="item-name">${esc(h.n)}</span>
            <span class="item-sub">${esc(fmtTime(d))}${sub ? ` · ${esc(sub)}` : ""}${changed}</span></span>
          ${st ? `<span class="badge ${BADGE[st] || ""}">${esc(st)}</span>` : ""}
        </button>
        <button class="hist-del" data-del="${i}" aria-label="${esc(h.n)} 기록 삭제">
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="6" y1="6" x2="18" y2="18"/><line x1="18" y1="6" x2="6" y2="18"/></svg>
        </button></div>`;
    }).join("");
  }
  async function openHistoryItem(h) {
    if (h.ocr) {
      if (!h.ocrText) return toast("사진 판독 기록은 이 기기에서 다시 열 수 없어요");
      const { a, r } = splitLabel(h.ocrText);
      let img = "";
      if (h.photo) { try { img = await cloud.photoUrl(h.photo); } catch { /* 사진 없이 열기 */ } }
      return openResult({ id: "사진 판독", n: "사진으로 읽은 제품", m: "", k: "포장지 사진", a, r, img, ocr: true }, "내 기록");
    }
    const prod = PRODUCTS.find(p => p.id === h.id);
    if (prod) return openResult(h.barcode ? { ...prod, barcode: h.barcode } : prod, "내 기록");
    if (h.barcode) return lookupBarcode(h.barcode);
    $("#search-input").value = h.n || "";
    openSearch();
    toast("제품 이름으로 다시 찾아봤어요");
  }
  async function deleteHistory(idx) {
    const items = idx == null ? histItems : [histItems[idx]];
    if (!items.length) return;
    if (idx == null && !confirm(`기록 ${items.length}개를 모두 지울까요? 되돌릴 수 없어요.`)) return;
    try {
      if (histFromCloud) await cloud.deleteHistory(items.map(h => h.cloudId), items.map(h => h.photo));
      const gone = new Set(items);
      if (!histFromCloud) store.history = store.history.filter(x => !items.some(h => h.at === x.at && h.id === x.id));
      histItems = histItems.filter(h => !gone.has(h));
      renderHistory();
      toast(items.length > 1 ? "기록을 모두 지웠어요" : "기록을 지웠어요");
    } catch (e) {
      console.warn("[ZeroLergy] 기록 삭제 실패", e);
      toast(cloud.friendlyError(e));
    }
  }
  $("#btn-open-history").addEventListener("click", openHistory);
  $("#acc-history").addEventListener("click", () => { $("#sheet-login").hidden = true; openHistory(); });
  $("#hist-list").addEventListener("click", e => {
    const del = e.target.closest("[data-del]");
    if (del) return deleteHistory(+del.dataset.del);
    const b = e.target.closest("[data-h]");
    if (b) openHistoryItem(histItems[+b.dataset.h]);
  });
  $("#btn-hist-clear").addEventListener("click", () => deleteHistory(null));

  // 공유받은 링크로 열었을 때: ?p=품목제조보고번호 또는 ?bc=바코드
  function openSharedLink() {
    const q = new URLSearchParams(location.search);
    const pid = q.get("p"), bc = q.get("bc");
    if (!pid && !bc) return;
    history.replaceState(null, "", siteUrl());
    if (bc) return lookupBarcode(bc);
    const prod = PRODUCTS.find(x => x.id === pid);
    if (prod) openResult(prod, "공유받은 링크");
    else toast("공유받은 제품을 찾지 못했어요");
  }

  // ---------- 시작 ----------
  renderMyChips();
  setMode("photo");
  startCamera();
  openSharedLink();
  startSync().then(() => {
    // 카카오로 처음 로그인했으면 가입 마무리 창(닉네임·알레르기·동의)을 띄움
    if (needsCompletion()) {
      renderSignupAllergy(); renderAccount(); $("#sheet-login").hidden = false;
      $("#sheet-allergy").hidden = true;
      return;
    }
    // 확인 메일 링크로 돌아왔는데 아직 비밀번호가 없으면 바로 정하게 함
    if (cloud.enabled && cloud.needsPassword && cloud.needsPassword()) {
      renderAccount(); $("#sheet-login").hidden = false;
      toast("이메일 확인이 끝났어요. 비밀번호를 정해주세요");
      return;
    }
    // 서버에도 이 기기에도 설정이 없으면 처음 한 번 선택 창을 띄움
    if (!localStorage.getItem("zl_allergies")) openAllergy();
  });
})();
