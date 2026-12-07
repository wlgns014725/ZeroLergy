// Supabase 동기화 모듈
// - 처음 열면 익명 계정으로 로그인 (로그인 화면 없이 사용자 구분)
// - 알레르기 설정: user_settings 테이블 (사용자당 1행)
// - 기록: scan_history 테이블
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
      if (!session) {
        const { data, error } = await client.auth.signInAnonymously();
        if (error) throw error;
        session = data.session;
      }
      cloud.userId = session.user.id;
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

  cloud.addHistory = async function (row) {
    if (!cloud.enabled) return;
    const { error } = await client.from("scan_history").insert(row);
    if (error) throw error;
  };

  cloud.listHistory = async function (limit = 100) {
    if (!cloud.enabled) return null;
    const { data, error } = await client.from("scan_history")
      .select("product_id, product_name, status, scanned_via, created_at")
      .order("created_at", { ascending: false }).limit(limit);
    if (error) throw error;
    return data;
  };

  window.ZL_CLOUD = cloud;
})();
