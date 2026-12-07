// ZeroLergy 판정 엔진 (scripts/allergen.py 의 analyze() 를 그대로 옮긴 것)
// 규칙(사전)은 data/rules.js 에서 읽는다. 사전을 고칠 때는 allergen.py 를 고치고
// python scripts/build_web_data.py 를 다시 실행하면 웹앱에도 반영된다.
(function () {
  const R = window.ZL_RULES;
  const ORDER = { "위험": 0, "확인 필요": 1, "표시상 해당 없음": 2 };

  function clean(t) {
    if (t == null) return "";
    t = String(t);
    if (/^(nan|none)$/i.test(t)) return "";
    return t.split(" ").join("");
  }

  function splitCross(text) {
    const parts = text.split(/[.。\n※*]/);
    const cross = parts.filter(p => R.cross.some(w => p.includes(w)));
    const main = parts.filter(p => !cross.includes(p));
    return [main.join("|"), cross.join("|")];
  }

  function find(text, rule) {
    (rule.exclude || []).forEach(ex => { text = text.split(ex).join("∅"); });
    const weak = [];
    (rule.weak_only || []).forEach(w => {
      if (text.includes(w)) { weak.push(w); text = text.split(w).join("∅"); }
    });
    const strong = rule.strong.filter(w => text.includes(w));
    (rule.weak || []).forEach(w => {
      if (text.includes(w) && !strong.some(s => s.includes(w))) weak.push(w);
    });
    return [strong, weak];
  }

  const uniq = a => Array.from(new Set(a)).sort();

  function analyze(allergyText, rawText, selected) {
    const allergy = clean(allergyText);
    const raw = clean(rawText);
    const labelUnknown = allergy === "" || R.unknown.some(w => allergy.includes(w));
    const [aMain, aCross] = splitCross(allergy);
    const [rMain, rCross] = splitCross(raw);

    const per = {};
    selected.forEach(name => {
      const rule = R.allergens[name] || { strong: [name], weak: [], exclude: [] };
      const [sLabel, wLabel] = find(aMain, rule);
      const [sRaw, wRaw] = find(rMain, rule);
      const [sCross, wCross] = find(aCross + "|" + rCross, rule);
      if (sLabel.length || sRaw.length) {
        const where = [];
        if (sLabel.length) where.push("알레르기 표시");
        if (sRaw.length) where.push("원재료");
        per[name] = { status: "위험", reason: where.join(" · ") + "에서 발견", words: uniq(sLabel.concat(sRaw)),
                      inLabel: sLabel.length > 0, inRaw: sRaw.length > 0 };
      } else if (wLabel.length || wRaw.length) {
        per[name] = { status: "확인 필요", reason: "원료가 불분명한 표현 발견", words: uniq(wLabel.concat(wRaw)) };
      } else if (sCross.length || wCross.length) {
        per[name] = { status: "확인 필요", reason: "혼입 가능 문구에서 발견", words: uniq(sCross.concat(wCross)) };
      } else if (labelUnknown || raw === "") {
        per[name] = { status: "확인 필요", reason: "알레르기 표시 정보 없음", words: [] };
      } else {
        per[name] = { status: "표시상 해당 없음", reason: "표시와 원재료에서 발견되지 않음", words: [] };
      }
    });

    const statuses = Object.values(per).map(v => v.status);
    const status = statuses.length ? statuses.sort((a, b) => ORDER[a] - ORDER[b])[0] : "확인 필요";
    return { status, perAllergen: per, labelUnknown };
  }

  window.ZL_ENGINE = { analyze, allergenNames: Object.keys(R.allergens) };
})();
