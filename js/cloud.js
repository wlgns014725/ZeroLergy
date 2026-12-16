// Supabase 동기화 모듈
// - 처음 열면 익명 계정으로 로그인 (로그인 화면 없이 사용자 구분)
// - 알레르기 설정: user_settings 테이블 (사용자당 1행)
// - 기록: scan_history 테이블
// - 사진 판독 기록의 포장지 사진: scan-photos 보관함 (사용자ID/시각.jpg)
// - 제품 등록 요청: product_requests 테이블 + product-requests 보관함 (../supabase/product_requests.sql)
// 테이블·보관함 만드는 SQL: ../supabase/schema.sql
// 설정이 없거나 서버 연결에 실패하면 enabled=false 로 두고, 앱은 이 기기 저장(localStorage)만 사용한다.
(function () {
  const cfg = window.ZL_SUPABASE || {};
  const cloud = { enabled: false, userId: null, error: null };
  let client = null;

  cloud.init = async function () {
    if (!cfg.url || !cfg.anonKey) { cloud.error = "설정 없음"; return false; }
    if (!window.supabase || !window.supabase.createClient) { cloud.error = "Supabase 라이브러리를 불러오지 못함"; return false; }
    try {
      client = window.supabase.createClient(cfg.url, cfg.anonKey);
      let { data: { session } } = await client.auth.getSession();
      if (await handleOAuthReturn()) return false;   // 카카오 로그인 화면으로 다시 이동하는 중
      if (!session) {
        const { data, error } = await client.auth.signInAnonymously();
        if (error) throw error;
        session = data.session;
      }
      // 저장된 세션의 사용자 정보는 오래됐을 수 있어서(예: 다른 기기에서 이메일 확인을 마친 경우) 서버에서 다시 받는다
      let user = session.user;
      try {
        const { data: fresh, error: uerr } = await client.auth.getUser();
        if (!uerr && fresh && fresh.user) {
          if (user.is_anonymous && !fresh.user.is_anonymous) await client.auth.refreshSession();
          user = fresh.user;
        }
      } catch { /* 네트워크 문제면 저장된 정보로 진행 */ }
      setUser(user);
      cloud.enabled = true;
      return true;
    } catch (e) {
      cloud.error = e.message || String(e);
      console.warn("[ZeroLergy] Supabase 연결 실패, 기기 저장만 사용:", cloud.error);
      return false;
    }
  };

  // 서버에 저장된 알레르기. 행이 없으면 null.
  cloud.loadAllergies = async function () {
    if (!cloud.enabled) return null;
    const { data, error } = await client.from("user_settings").select("allergies").maybeSingle();
    if (error) throw error;
    return data ? data.allergies : null;
  };

  cloud.saveAllergies = async function (allergies) {
    if (!cloud.enabled) return;
    const { error } = await client.from("user_settings")
      .upsert({ user_id: cloud.userId, allergies, updated_at: new Date().toISOString() });
    if (error) throw error;
  };

  // barcode 칸이 아직 없는 DB에서도 저장되도록, 그 칸 오류면 barcode 없이 다시 저장한다
  const missingBarcodeCol = e => e && /barcode/i.test(e.message || "") && /column|schema/i.test(e.message || "");
  cloud.addHistory = async function (row) {
    if (!cloud.enabled) return;
    let { error } = await client.from("scan_history").insert(row);
    if (error && "barcode" in row && missingBarcodeCol(error)) {
      const { barcode, ...rest } = row;
      ({ error } = await client.from("scan_history").insert(rest));
    }
    if (error) throw error;
  };

  // 기록 지우기. 지운 행이 없으면(삭제 권한 정책이 없을 때) 오류로 알린다.
  cloud.deleteHistory = async function (ids, photoPaths = []) {
    if (!cloud.enabled) return;
    const { data, error } = await client.from("scan_history").delete().in("id", ids).select("id");
    if (error) throw error;
    if (!data || !data.length) throw new Error("history delete not allowed");
    const paths = photoPaths.filter(Boolean);
    if (paths.length) await client.storage.from("scan-photos").remove(paths).catch(() => {});
  };

  // 사진(data URL 또는 Blob)을 내 폴더에 올리고 보관함 안의 위치를 돌려준다.
  cloud.uploadPhoto = async function (photo) {
    if (!cloud.enabled) return null;
    const blob = typeof photo === "string" ? await (await fetch(photo)).blob() : photo;
    const ext = blob.type === "image/png" ? "png" : blob.type === "image/webp" ? "webp" : "jpg";
    const path = `${cloud.userId}/${Date.now()}.${ext}`;
    const { error } = await client.storage.from("scan-photos")
      .upload(path, blob, { contentType: blob.type || "image/jpeg", upsert: false });
    if (error) throw error;
    return path;
  };

  // 비공개 보관함 사진을 화면에 띄울 임시 주소 (기본 1시간)
  cloud.photoUrl = async function (path, seconds = 3600) {
    if (!cloud.enabled || !path) return null;
    const { data, error } = await client.storage.from("scan-photos").createSignedUrl(path, seconds);
    if (error) throw error;
    return data.signedUrl;
  };

  cloud.listHistory = async function (limit = 100) {
    if (!cloud.enabled) return null;
    const cols = "id, product_id, product_name, status, allergies, scanned_via, ocr_text, photo_path, created_at";
    const q = c => client.from("scan_history").select(c).order("created_at", { ascending: false }).limit(limit);
    let { data, error } = await q(cols + ", barcode");
    if (error && missingBarcodeCol(error)) ({ data, error } = await q(cols));
    if (error) throw error;
    return data;
  };

  // ---------- 제품 등록 요청 (product_requests 테이블 + product-requests 보관함) ----------
  // photos: [{ blob, tag }]  tag 예: front(앞면) / label(원재료·알레르기 표시면) / barcode(바코드 면)
  cloud.submitRequest = async function (req, photos = []) {
    if (!cloud.enabled) throw new Error("서버에 연결되지 않았어요");
    const stamp = Date.now();
    const bucket = client.storage.from("product-requests");
    const paths = [];
    try {
      for (const { blob, tag } of photos) {
        const path = `${cloud.userId}/${stamp}_${tag}.jpg`;
        const { error } = await bucket.upload(path, blob, { contentType: blob.type || "image/jpeg", upsert: false });
        if (error) throw error;
        paths.push(path);
      }
      const { error } = await client.from("product_requests").insert({ ...req, photo_paths: paths });
      if (error) throw error;
    } catch (e) {
      if (paths.length) await bucket.remove(paths).catch(() => {});   // 요청이 실패하면 올린 사진도 지운다
      throw e;
    }
  };

  cloud.listRequests = async function (limit = 30) {
    if (!cloud.enabled) return [];
    const { data, error } = await client.from("product_requests")
      .select("id, barcode, product_name, kind, status, admin_note, created_at")
      .order("created_at", { ascending: false }).limit(limit);
    if (error) throw error;
    return data;
  };

  // ---------- 회원 프로필 (profiles 테이블) ----------
  cloud.loadProfile = async function () {
    if (!cloud.enabled) return null;
    const { data, error } = await client.from("profiles")
      .select("nickname, birth_year, agreed_privacy_at, agreed_health_at").maybeSingle();
    if (error) throw error;
    return data;
  };
  cloud.saveProfile = async function (p) {
    if (!cloud.enabled) return;
    const { error } = await client.from("profiles")
      .upsert({ user_id: cloud.userId, ...p, updated_at: new Date().toISOString() });
    if (error) throw error;
  };

  // 닉네임만 바꾼다 (다른 프로필 항목·동의 기록은 그대로)
  cloud.updateNickname = async function (nickname) {
    if (!cloud.enabled || !cloud.userId) throw new Error("로그인 상태가 아니에요");
    const { error } = await client.from("profiles")
      .update({ nickname, updated_at: new Date().toISOString() }).eq("user_id", cloud.userId);
    if (error) throw error;
  };

  // ---------- 회원가입 / 로그인 ----------
  // 처음에는 익명(임시) 계정으로 쓰다가, 회원가입하면 같은 계정에 이메일·비밀번호를 붙인다.
  // 그래서 회원가입해도 user_id 가 그대로라 알레르기 설정·기록·사진이 모두 이어진다.
  function setUser(u) {
    cloud._user = u || null;
    cloud.userId = u ? u.id : null;
    cloud.email = u && !u.is_anonymous ? (u.email || u.new_email || null) : null;
    cloud.isMember = !!(u && !u.is_anonymous);
    cloud.pendingEmail = u && u.is_anonymous ? (u.new_email || null) : null;  // 확인 메일을 기다리는 주소
    const ids = (u && u.identities) || [];
    cloud.viaKakao = ids.some(i => i.provider === "kakao");
    const kakao = ids.find(i => i.provider === "kakao");
    cloud.kakaoName = kakao && kakao.identity_data ? (kakao.identity_data.nickname || kakao.identity_data.name || kakao.identity_data.full_name || null) : null;
  }

  // ---------- 카카오 로그인 ----------
  // 임시 계정이면 카카오를 '연결'해서 같은 계정(user_id)을 유지하고,
  // 그 카카오 계정이 이미 다른 회원 것이면 돌아온 뒤 그 회원으로 '로그인'한다.
  const KAKAO_TRY = "zl_kakao_try";
  // 서버(Supabase)에서 카카오 로그인이 켜져 있는지 확인한다.
  // 꺼져 있는데 이동하면 카카오 화면 대신 영문 오류 페이지가 떠서, 이동하기 전에 막는다.
  let kakaoReady = null;
  async function kakaoEnabled() {
    if (kakaoReady !== null) return kakaoReady;
    try {
      const r = await fetch(cfg.url + "/auth/v1/settings", { headers: { apikey: cfg.anonKey } });
      const j = await r.json();
      kakaoReady = !!(j && j.external && j.external.kakao);
    } catch { return true; }   // 확인을 못 하면 일단 이동해 본다
    return kakaoReady;
  }
  cloud.kakao = async function () {
    if (!cloud.enabled) throw new Error("서버에 연결되지 않았어요");
    if (!(await kakaoEnabled())) throw new Error("kakao provider is not enabled");
    const options = { redirectTo: redirectUrl() };
    if (cloud._user && cloud._user.is_anonymous && client.auth.linkIdentity) {
      sessionStorage.setItem(KAKAO_TRY, "link");
      const { error } = await client.auth.linkIdentity({ provider: "kakao", options });
      if (!error) return;                       // 카카오 화면으로 이동
      console.warn("[ZeroLergy] 카카오 연결 실패, 로그인으로 진행:", error.message);
    }
    sessionStorage.setItem(KAKAO_TRY, "signin");
    const { error } = await client.auth.signInWithOAuth({ provider: "kakao", options });
    if (error) { sessionStorage.removeItem(KAKAO_TRY); throw error; }
  };
  // 카카오에서 돌아왔을 때 주소에 붙은 오류 처리. true 면 다시 이동 중이라 화면 처리를 멈춘다.
  async function handleOAuthReturn() {
    const q = new URLSearchParams(location.search), h = new URLSearchParams(location.hash.slice(1));
    const code = q.get("error_code") || h.get("error_code");
    const desc = q.get("error_description") || h.get("error_description");
    const tried = sessionStorage.getItem(KAKAO_TRY);
    sessionStorage.removeItem(KAKAO_TRY);
    if (!code && !q.get("error") && !h.get("error")) return false;
    history.replaceState(null, "", redirectUrl());   // 주소의 오류 표시 지우기
    if (tried === "link" && /already|exists|linked/i.test(String(code) + String(desc))) {
      // 이미 가입된 카카오 계정 → 그 계정으로 로그인
      sessionStorage.setItem(KAKAO_TRY, "signin");
      await client.auth.signInWithOAuth({ provider: "kakao", options: { redirectTo: redirectUrl() } });
      return true;
    }
    cloud.oauthError = desc || code;
    return false;
  }
  const redirectUrl = () => location.origin + location.pathname;
  const friendly = e => {
    const m = String(e && (e.message || e)).toLowerCase();
    if (m.includes("history delete not allowed")) return "기록을 지울 권한이 아직 없어요. (관리자: 삭제 정책 SQL 필요)";
    if (m.includes("provider is not enabled")) return "카카오 로그인은 준비 중이에요. 지금은 이메일로 가입해 주세요.";
    if (m.includes("already") && (m.includes("registered") || m.includes("exists") || m.includes("use"))) return "이미 가입된 이메일이에요. 로그인해 주세요.";
    if (m.includes("invalid login credentials")) return "이메일 또는 비밀번호가 맞지 않아요.";
    if (m.includes("email not confirmed")) return "아직 이메일 확인이 안 됐어요. 메일함의 확인 링크를 눌러주세요.";
    if (m.includes("password") && (m.includes("least") || m.includes("short") || m.includes("weak"))) return "비밀번호는 6자 이상으로 정해주세요.";
    if (m.includes("rate limit") || m.includes("too many")) return "잠시 후 다시 시도해 주세요. (메일 발송 횟수 제한)";
    if (m.includes("invalid") && m.includes("email")) return "이메일 주소 형식을 확인해 주세요.";
    return "처리하지 못했어요: " + (e && e.message || e);
  };
  cloud.friendlyError = friendly;

  // 회원가입: 지금의 임시 계정에 이메일과 비밀번호를 붙인다.
  // 결과: "done"(바로 완료) 또는 "check-email"(확인 메일 발송, 링크를 누르면 완료)
  // profile·allergies 를 주면 이메일을 붙이기 전에 먼저 저장한다 (같은 계정이라 그대로 이어짐)
  cloud.signUp = async function (email, password, extra) {
    if (!cloud.enabled) throw new Error("서버에 연결되지 않았어요");
    if (extra && extra.profile) await cloud.saveProfile(extra.profile);
    if (extra && extra.allergies) await cloud.saveAllergies(extra.allergies);
    const { data, error } = await client.auth.updateUser({ email }, { emailRedirectTo: redirectUrl() });
    if (error) throw error;
    const u = data.user;
    if (u && u.email === email && !u.new_email) {
      // 이메일 확인이 꺼져 있으면 바로 붙는다 → 비밀번호 설정
      const r = await client.auth.updateUser({ password, data: { pw_set: true } });
      if (r.error) throw r.error;
      const s = await client.auth.refreshSession();
      setUser(s.data && s.data.user ? s.data.user : r.data.user);
      return "done";
    }
    setUser(u);
    return "check-email";
  };

  // 이메일 확인 링크로 돌아온 뒤, 아직 비밀번호가 없으면 정한다
  cloud.needsPassword = function () {
    return cloud.isMember && !cloud.viaKakao && !(cloud._user && cloud._user.user_metadata && cloud._user.user_metadata.pw_set);
  };
  cloud.setPassword = async function (password) {
    const { data, error } = await client.auth.updateUser({ password, data: { pw_set: true } });
    if (error) throw error;
    cloud._user = data.user;
  };

  // 로그인: 다른 계정으로 바뀌므로, 지금 기기에 있던 임시 계정의 기록은 이어지지 않는다.
  cloud.signIn = async function (email, password) {
    const { data, error } = await client.auth.signInWithPassword({ email, password });
    if (error) throw error;
    cloud._user = data.user;
    setUser(data.user);
  };

  // 로그아웃: 로그아웃 후에는 새 임시 계정으로 다시 시작한다.
  cloud.signOut = async function () {
    await client.auth.signOut();
    setUser(null);
    cloud.enabled = false;
    return cloud.init();
  };

  // 회원 탈퇴: 내 사진을 먼저 지우고(DB 함수로는 사진 파일을 지울 수 없음) 계정을 지운다.
  // 계정이 지워지면 프로필·알레르기 설정·기록은 DB에서 함께 지워진다.
  cloud.deleteAccount = async function () {
    if (!cloud.enabled || !cloud.userId) throw new Error("로그인 상태가 아니에요");
    for (const name of ["scan-photos", "product-requests"]) {
      const bucket = client.storage.from(name);
      for (;;) {
        const { data: files, error } = await bucket.list(cloud.userId, { limit: 100 });
        if (error) {
          if (name === "product-requests" && /not found/i.test(error.message)) break;   // 보관함을 아직 안 만든 경우
          throw error;
        }
        if (!files || !files.length) break;
        const { error: rmErr } = await bucket.remove(files.map(f => `${cloud.userId}/${f.name}`));
        if (rmErr) throw rmErr;
        if (files.length < 100) break;
      }
    }
    const { error } = await client.rpc("delete_my_account");
    if (error) throw error;
    try { await client.auth.signOut({ scope: "local" }); } catch { /* 이미 지워진 계정 */ }
    setUser(null);
    cloud.enabled = false;
    return cloud.init();   // 새 임시 계정으로 다시 시작
  };

  window.ZL_CLOUD = cloud;
})();
