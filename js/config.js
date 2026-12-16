// Supabase 연결 정보
// Supabase 대시보드 > Project Settings > API 에서 복사해 넣으세요.
// - url     : Project URL (https://xxxx.supabase.co)
// - anonKey : anon public 키 (또는 publishable 키). 웹앱에 공개되는 키라 넣어도 괜찮아요.
//             ⚠️ service_role / secret 키는 절대 여기에 넣지 마세요.
// 비워 두면 서버 없이 이 기기(브라우저)에만 저장해요.
window.ZL_SUPABASE = {
  url: "https://btmncwerxgtsnfhkczvi.supabase.co",
  anonKey: "sb_publishable_8elEnXzW2MEjvg2kp0l2-A_BYqCGcif"
};

// 카카오톡 공유: Kakao Developers > 앱 > 플랫폼 키 > JavaScript 키
// (웹에 공개되는 키라 넣어도 괜찮아요. JavaScript 키 설정의 'JavaScript SDK 도메인'에
//  https://wlgns014725.github.io 를 등록해야 동작해요)
// 비워 두면 휴대폰 기본 공유 창(카카오톡 포함)이나 링크 복사로 공유해요.
window.ZL_KAKAO_JS_KEY = "8d3fea6fcb11de661c2cf509b9ff766e";
