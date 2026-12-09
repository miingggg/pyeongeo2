// ==========================================================================
// 3단계: 나이스 교과평가 엑셀 자동 파싱 + 맞춤법·명사형 검수 + 점수 입력 표 + 엑셀 출력
// ==========================================================================
let currentGridFilter = "all"; // "all" | "missing_score" | "needs_review"

const KOREAN_SPELLING_RULES = [
  { pattern: /할수있/g, hint: "할수있 → 할 수 있" },
  { pattern: /할수없/g, hint: "할수없 → 할 수 없" },
  { pattern: /([가-힣])수있/g, hint: "수있 → 수 있" },
  { pattern: /([가-힣])수없/g, hint: "수없 → 수 없" },
  { pattern: /([가-힣]{2,})할수(?=\s|[.,]|$)/g, hint: "할수 → 할 수" },
  { pattern: /([가-힣])것같/g, hint: "것같 → 것 같" },
  { pattern: /뿐만아니라/g, hint: "뿐만아니라 → 뿐만 아니라" },
  { pattern: /([가-힣])뿐아니라/g, hint: "뿐아니라 → 뿐 아니라" },
  { pattern: /는데도불구하고/g, hint: "는데도불구하고 → 는데도 불구하고" },
  { pattern: /([가-힣])지못하/g, hint: "지못하 → 지 못하" },
  { pattern: /([가-힣])지않/g, hint: "지않 → 지 않" },
  { pattern: /([가-힣])게되/g, hint: "게되 → 게 되" },
  { pattern: /되요/g, hint: "되요 → 돼요/됨" },
  { pattern: /안되([는고며서면.])/g, hint: "안되 → 안 돼" },
  { pattern: /안됀/g, hint: "안됀 → 안 된" },
  { pattern: /몇일/g, hint: "몇일 → 며칠" },
  { pattern: /금새/g, hint: "금새 → 금세" },
  { pattern: /어떻해/g, hint: "어떻해 → 어떻게" },
  { pattern: /역활/g, hint: "역활 → 역할" },
  { pattern: /설레임/g, hint: "설레임 → 설렘" },
  { pattern: /바램/g, hint: "바램 → 바람" },
  { pattern: /일찍히/g, hint: "일찍히 → 일찍이" },
  { pattern: /깨끗히/g, hint: "깨끗히 → 깨끗이" },
  { pattern: /꼼꼼히(?![가-힣])/g, hint: null },
  { pattern: /곰곰히/g, hint: "곰곰히 → 곰곰이" },
  { pattern: /깊숙히/g, hint: "깊숙히 → 깊숙이" },
  { pattern: /([가-힣])으로서([가-힣])/g, hint: null },
  { pattern: /(을를|를을|이가|은는|와과)/g, hint: "조사 중복 확인" },
  { pattern: /\s{2,}/g, hint: "중복 띄어쓰기" },
  { pattern: /\s+[.,!?]/g, hint: "문장부호 앞 띄어쓰기" }
];

function checkNominalEnding(txt) {
  const sentences = String(txt || "")
    .split(/(?<=[.!?])\s+/)
    .map(s => s.trim())
    .filter(Boolean);

  if (sentences.length === 0) return true;

  const nominalEndRegex = /(함|임|음|됨|짐|움|기|력|태도|모습|능력|수준|특징|성향|자세|역량|이해|표현|활용|참여|실천|탐구|발표|정리|분석|해결|협동|배려)[.!]?$/;
  const nonNominalVerbRegex = /(한다|했다|된다|됐다|이다|였다|습니다|ㅂ니다|했다|한다|한다\.|했다\.|이다\.|였다\.|습니다\.|ㅂ니다\.)$/;

  for (const sent of sentences) {
    if (nonNominalVerbRegex.test(sent)) {
      return false;
    }
    if (!nominalEndRegex.test(sent)) {
      return false;
    }
  }
  return true;
}

function checkKoreanSpellingAndSpacing(txt) {
  const issues = [];
  const str = String(txt || "");
  for (const rule of KOREAN_SPELLING_RULES) {
    if (!rule.hint) continue;
    rule.pattern.lastIndex = 0;
    if (rule.pattern.test(str)) {
      if (!issues.includes(rule.hint)) {
        issues.push(rule.hint);
      }
    }
  }
  return issues;
}

function renderSubjectDropdown(mainDb) {
  const sel = document.getElementById("activeSubjectSelect");
  const prevVal = sel.value;
  const subjects = Object.keys(mainDb);
  sel.textContent = "";

  if (subjects.length === 0) {
    const opt = document.createElement("option");
    opt.value = "";
    opt.textContent = "등록된 과목 없음";
    sel.appendChild(opt);
    return;
  }

  subjects.forEach(sub => {
    const opt = document.createElement("option");
    opt.value = sub;
    opt.textContent = sub;
    sel.appendChild(opt);
  });

  if (prevVal && subjects.includes(prevVal)) {
    sel.value = prevVal;
  } else {
    sel.value = subjects[0];
  }
}

function parseNeisGradeValue(raw) {
  const s = String(raw || "").replace(/\s+/g, "").trim();
  if (!s) return null;
  if (s === "1" || s === "매우우수" || s === "매우잘함" || s === "상") return 1;
  if (s === "2" || s === "우수" || s === "잘함") return 2;
  if (s === "3" || s === "보통" || s === "중") return 3;
  if (s === "4" || s === "노력요함" || s === "하") return 4;
  return null;
}

function handleNeisScoreFileChange(event) {
  const files = event.target.files ? Array.from(event.target.files) : [];
  if (files.length > 0) processNeisScoreFiles(files);
  event.target.value = "";
}

function readSingleNeisFileRows(file) {
  return new Promise((resolve, reject) => {
    const ext = file.name.split(".").pop().toLowerCase();
    if (!["xlsx", "xls", "csv"].includes(ext)) {
      reject(new Error(`'${file.name}'은(는) 지원하지 않는 형식입니다. (.xlsx, .xls, .csv만 지원)`));
      return;
    }
    const reader = new FileReader();
    reader.onload = function(e) {
      try {
        const data = new Uint8Array(e.target.result);
        const workbook = XLSX.read(data, { type: "array" });
        const sheet = workbook.Sheets[workbook.SheetNames[0]];
        const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: "" });
        resolve(rows);
      } catch (err) {
        reject(new Error(`'${file.name}' 읽기 오류: ${err.message}`));
      }
    };
    reader.onerror = () => reject(new Error(`'${file.name}' 파일을 읽을 수 없습니다.`));
    reader.readAsArrayBuffer(file);
  });
}

function isRowBelongingToSubject(rowJoined, sub, codePrefixMap) {
  const normRow = String(rowJoined || "").replace(/\s+/g, "");
  if (!normRow) return true;

  const normSub = String(sub || "").replace(/\s+/g, "");
  const targetCodeChars = Object.keys(codePrefixMap || {}).filter(ch => {
    const candidates = codePrefixMap[ch] || [];
    return candidates.some(cand => normSub.includes(cand.replace(/\s+/g, "")));
  });

  // 학교자율시간 등 표준 교과 코드가 매칭되지 않는 과목은 필터 제한 없이 허용
  if (targetCodeChars.length === 0) {
    return true;
  }

  // 표준 교과일 경우, 명백히 다른 교과 코드가 적힌 줄만 제외하고 코드가 없는 줄은 허용
  const anyCodeMatch = normRow.match(/\[[1-6]([국사도수과실체음미영바슬즐통])\d{2}-\d{2}\]/);
  if (anyCodeMatch && !targetCodeChars.includes(anyCodeMatch[1])) {
    return false;
  }

  return true;
}

function extractGradesFromNeisRows(rows, units, studentNoSet, sub, codePrefixMap) {
  let isNeisVertical = false;
  let noCol = -1;
  let levelCol = -1;

  for (let r = 0; r < Math.min(rows.length, 30); r++) {
    const rowStrs = rows[r].map(c => String(c || "").replace(/\s+/g, ""));
    const foundNoIdx = rowStrs.findIndex(c => c === "반/번호" || c === "번호");
    const foundLevelIdx = rowStrs.findIndex(c => c === "단계" || c === "성취수준");
    if (foundNoIdx !== -1 && foundLevelIdx !== -1) {
      isNeisVertical = true;
      noCol = foundNoIdx;
      levelCol = foundLevelIdx;
      break;
    }
  }

  const studentGradesMap = {};

  if (isNeisVertical) {
    let currentNo = null;
    for (let r = 0; r < rows.length; r++) {
      const row = rows[r];
      const rowJoined = row.map(c => String(c || "").trim()).join(" ");
      if (!rowJoined.trim()) continue;

      const cellNoRaw = String(row[noCol] || "").trim();
      const cellLevelRaw = String(row[levelCol] || "").trim();

      if (cellNoRaw.replace(/\s+/g, "") === "반/번호" || cellNoRaw.replace(/\s+/g, "") === "번호") {
        continue;
      }
      if (rowJoined.includes("초등학교") || /^\d+\s*\/\s*\d+$/.test(cellNoRaw)) {
        continue;
      }

      let parsedNo = null;
      if (cellNoRaw !== "") {
        const nums = cellNoRaw.match(/\d+/g);
        if (nums && nums.length > 0) {
          parsedNo = Number(nums[nums.length - 1]);
        }
      }

      if (parsedNo !== null && studentNoSet.has(parsedNo)) {
        currentNo = parsedNo;
        if (!studentGradesMap[currentNo]) {
          studentGradesMap[currentNo] = [];
        }
      }

      if (currentNo !== null && isRowBelongingToSubject(rowJoined, sub, codePrefixMap)) {
        const parsedGrade = parseNeisGradeValue(cellLevelRaw);
        if (parsedGrade !== null) {
          studentGradesMap[currentNo].push(parsedGrade);
        }
      }
    }
  } else {
    for (let r = 0; r < rows.length; r++) {
      const row = rows[r];
      const nums = String(row[0] || "").trim().match(/\d+/g);
      if (!nums) continue;
      const no = Number(nums[nums.length - 1]);
      if (!studentNoSet.has(no)) continue;

      const grades = [];
      for (let c = 1; c < row.length; c++) {
        const g = parseNeisGradeValue(row[c]);
        if (g !== null) grades.push(g);
      }
      if (grades.length > 0) {
        studentGradesMap[no] = grades;
      }
    }
  }

  return studentGradesMap;
}

async function processNeisScoreFiles(fileList) {
  const files = Array.isArray(fileList) ? fileList : Array.from(fileList || []);
  if (files.length === 0) return;

  const selectedSub = document.getElementById("activeSubjectSelect").value;
  const mainDb = loadJson(STORAGE_KEYS.MAIN_DB, {});
  const students = loadJson(STORAGE_KEYS.STUDENTS, []);

  if (Object.keys(mainDb).length === 0) {
    return alert("먼저 2단계에서 과목 DB를 반영해 주세요.");
  }
  if (students.length === 0) {
    return alert("먼저 1단계에서 학생 명렬표를 등록해 주세요.");
  }

  const codePrefixMap = {
    "국": ["국어"],
    "사": ["사회"],
    "도": ["도덕"],
    "수": ["수학"],
    "과": ["과학"],
    "실": ["실과"],
    "체": ["체육"],
    "음": ["음악"],
    "미": ["미술"],
    "영": ["영어"],
    "바": ["바른 생활", "바른생활"],
    "슬": ["슬기로운 생활", "슬기로운생활"],
    "즐": ["즐거운 생활", "즐거운생활"],
    "통": ["통합", "바른 생활", "슬기로운 생활", "즐거운 생활"]
  };

  const studentNoSet = new Set(students.map(s => Number(s.no)));
  const allScores = loadJson(STORAGE_KEYS.SCORES_DATA, {});
  const summaries = [];
  const errors = [];
  let lastAppliedSub = "";

  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    try {
      const rows = await readSingleNeisFileRows(f);
      const sub = detectSubjectFromNeisRows(rows, f.name, mainDb, selectedSub);
      if (!sub || !mainDb[sub]) {
        errors.push(`'${f.name}': 일치하는 교과 DB를 찾지 못했습니다.`);
        continue;
      }

      const units = mainDb[sub];
      const studentGradesMap = extractGradesFromNeisRows(rows, units, studentNoSet, sub, codePrefixMap);
      const matchedNos = Object.keys(studentGradesMap).map(Number);

      if (matchedNos.length === 0) {
        errors.push(`'${f.name}'(${sub}): 명렬표 번호와 일치하는 평가 단계를 찾지 못했습니다.`);
        continue;
      }

      if (!allScores[sub]) allScores[sub] = {};
      let appliedCount = 0;

      matchedNos.forEach(no => {
        const gList = studentGradesMap[no];
        if (!gList || gList.length === 0) return;
        if (!allScores[sub][no]) {
          allScores[sub][no] = { grades: {}, report: "", modified: false, manualEdited: false, variantOffset: 0 };
        }
        units.forEach((u, uIdx) => {
          if (uIdx < gList.length) {
            allScores[sub][no].grades[u.unitName] = gList[uIdx];
          }
        });
        allScores[sub][no].modified = true;
        appliedCount++;
      });

      lastAppliedSub = sub;
      const itemCount = studentGradesMap[matchedNos[0]].length;
      summaries.push(`${sub} ${appliedCount}명(${itemCount}개 항목)`);
    } catch (err) {
      errors.push(err.message);
    }
  }

  if (summaries.length > 0) {
    saveJson(STORAGE_KEYS.SCORES_DATA, allScores);
    const selectEl = document.getElementById("activeSubjectSelect");
    if (selectEl && lastAppliedSub && selectEl.value !== lastAppliedSub) {
      selectEl.value = lastAppliedSub;
    }
    handleSelectSubjectTab();
  }

  if (summaries.length > 0 && errors.length === 0) {
    showStatus(`총 ${summaries.length}개 파일 반영 완료: ${summaries.join(" · ")}`, 5000);
  } else if (summaries.length > 0 && errors.length > 0) {
    showStatus(`일부 반영 완료 (${summaries.join(" · ")}) · 확인 필요 ${errors.length}건`, 5000);
    alert("일부 파일은 반영되었으나 확인이 필요한 항목이 있습니다:\n\n" + errors.join("\n"));
  } else {
    alert("점수를 반영하지 못했습니다:\n\n" + errors.join("\n"));
  }
}

function detectSubjectFromNeisRows(rows, fileName, mainDb, fallbackSub) {
  const subjects = Object.keys(mainDb || {});
  if (subjects.length === 0) return fallbackSub;

  const codePrefixMap = {
    "국": ["국어"],
    "사": ["사회"],
    "도": ["도덕"],
    "수": ["수학"],
    "과": ["과학"],
    "실": ["실과"],
    "체": ["체육"],
    "음": ["음악"],
    "미": ["미술"],
    "영": ["영어"],
    "바": ["바른 생활", "바른생활"],
    "슬": ["슬기로운 생활", "슬기로운생활"],
    "즐": ["즐거운 생활", "즐거운생활"],
    "통": ["통합", "바른 생활", "슬기로운 생활", "즐거운 생활"]
  };

  const rawTextSample = rows.slice(0, 80)
    .map(r => r.map(c => String(c || "")).join(" "))
    .join("\n");
  const normSample = rawTextSample.replace(/\s+/g, "");

  const codeMatches = normSample.match(/\[[1-6]([국사도수과실체음미영바슬즐통])\d{2}-\d{2}\]/g);
  if (codeMatches && codeMatches.length > 0) {
    const codeCounts = {};
    codeMatches.forEach(m => {
      const ch = m.charAt(2);
      codeCounts[ch] = (codeCounts[ch] || 0) + 1;
    });
    const topCode = Object.keys(codeCounts).sort((a, b) => codeCounts[b] - codeCounts[a])[0];
    const candidates = codePrefixMap[topCode] || [];
    for (const cand of candidates) {
      const matchedSub = subjects.find(s => s.replace(/\s+/g, "").includes(cand.replace(/\s+/g, "")));
      if (matchedSub) return matchedSub;
    }
  }

  const scores = {};
  subjects.forEach(s => { scores[s] = 0; });

  const headerArea = rows.slice(0, 6).map(r => r.join(" ")).join(" ") + " " + String(fileName || "");
  const normHeader = headerArea.replace(/\s+/g, "");
  subjects.forEach(s => {
    const normSub = s.replace(/\s+/g, "");
    if (normSub.length >= 2 && normHeader.includes(normSub)) {
      scores[s] += 25;
    }
  });

  subjects.forEach(s => {
    const unitList = mainDb[s] || [];
    unitList.forEach(u => {
      const cleanUnit = String(u.unitName || "")
        .replace(/^\d+[.)\s-]*/, "")
        .replace(/\s+/g, "");
      if (cleanUnit.length >= 3 && normSample.includes(cleanUnit)) {
        scores[s] += 15;
      }
      const tokens = String(u.unitName || "")
        .replace(/^\d+[.)\s-]*/, "")
        .split(/[\s(),./-]+/)
        .filter(t => t.length >= 2 && !["하기", "알기", "이해", "탐구", "활동", "평가"].includes(t));
      tokens.forEach(tok => {
        if (normSample.includes(tok)) {
          scores[s] += 3;
        }
      });
    });
  });

  const bestSub = subjects.slice().sort((a, b) => scores[b] - scores[a])[0];
  if (bestSub && scores[bestSub] > 0) {
    return bestSub;
  }
  return fallbackSub;
}

// ==========================================================================
// 점수 누락 및 평어 품질·맞춤법·명사형 종결 검수 헬퍼
// ==========================================================================
function evaluateReportQuality(reportText, missingUnitNames) {
  const txt = String(reportText || "").trim();
  const warnings = [];

  if (missingUnitNames && missingUnitNames.length > 0) {
    warnings.push(`점수 누락(${missingUnitNames.length}개)`);
  }
  if (!txt) {
    warnings.push("평어 미작성");
    return { warnings, isOk: false };
  }
  if (txt.length < 50) {
    warnings.push("분량 짧음(<50자)");
  } else if (txt.length > 500) {
    warnings.push("분량 초과(>500자)");
  }
  if (!txt.endsWith(".") && !txt.endsWith("!")) {
    warnings.push("마침표 누락");
  }
  if (!checkNominalEnding(txt)) {
    warnings.push("명사형 종결 확인(~함./~임.)");
  }
  if (["\"", "'"].some(q => txt.includes(q))) {
    warnings.push("따옴표 포함");
  }
  if (typeof FORBIDDEN_WORDS !== "undefined") {
    const hit = FORBIDDEN_WORDS.find(fw => txt.includes(fw));
    if (hit) {
      warnings.push(`금칙어(${hit})`);
    }
  }

  const spellingIssues = checkKoreanSpellingAndSpacing(txt);
  spellingIssues.slice(0, 2).forEach(sp => {
    warnings.push(`맞춤법(${sp})`);
  });

  return { warnings, isOk: warnings.length === 0 };
}

function summarizeSubjectAudit(units, students, subScores) {
  const gradeCounts = { "1": 0, "2": 0, "3": 0, "4": 0 };
  const missingScoreStudents = [];
  let needsReviewCount = 0;

  students.forEach(stu => {
    const rec = subScores[stu.no] || { grades: {}, report: "" };
    const missingUnits = [];
    units.forEach(u => {
      const val = Number((rec.grades || {})[u.unitName]);
      if ([1, 2, 3, 4].includes(val)) {
        gradeCounts[String(val)]++;
      } else {
        missingUnits.push(u.unitName);
      }
    });
    if (missingUnits.length > 0) {
      missingScoreStudents.push({ no: stu.no, name: stu.name, missingUnits });
    }
    const qa = evaluateReportQuality(rec.report, missingUnits);
    if (!qa.isOk) {
      needsReviewCount++;
    }
  });

  return { gradeCounts, missingScoreStudents, needsReviewCount };
}

function formatGradeDistributionText(gradeCounts) {
  return `등급 분포: 매우잘함 ${gradeCounts["1"]} · 잘함 ${gradeCounts["2"]} · 보통 ${gradeCounts["3"]} · 노력요함 ${gradeCounts["4"]}`;
}

function setGridFilter(filterMode) {
  currentGridFilter = filterMode;
  handleSelectSubjectTab();
}

function autoResizeTextarea(el) {
  el.style.height = "auto";
  el.style.height = Math.max(58, el.scrollHeight + 2) + "px";
}

function handleSelectSubjectTab() {
  const container = document.getElementById("scoreGridContainer");
  container.textContent = "";

  const sub = document.getElementById("activeSubjectSelect").value;
  const mainDb = loadJson(STORAGE_KEYS.MAIN_DB, {});
  const students = loadJson(STORAGE_KEYS.STUDENTS, []);

  if (!sub || !mainDb[sub]) {
    const p = document.createElement("p");
    p.className = "help";
    p.textContent = "2단계에서 과목 DB를 먼저 반영하면 여기에 점수 입력 표가 나타납니다.";
    container.appendChild(p);
    return;
  }
  if (students.length === 0) {
    const p = document.createElement("p");
    p.className = "help";
    p.textContent = "1단계에서 학생 명렬표를 먼저 등록해 주세요.";
    container.appendChild(p);
    return;
  }

  const units = mainDb[sub];
  const scoresData = loadJson(STORAGE_KEYS.SCORES_DATA, {});
  const subScores = scoresData[sub] || {};

  const audit = summarizeSubjectAudit(units, students, subScores);
  const auditPanel = document.createElement("div");
  auditPanel.className = "audit-panel";

  const statsRow = document.createElement("div");
  statsRow.className = "audit-stats-row";

  const pillTotal = document.createElement("span");
  pillTotal.className = "audit-pill info";
  pillTotal.textContent = `전체 ${students.length}명`;
  statsRow.appendChild(pillTotal);

  const pillMissing = document.createElement("span");
  pillMissing.className = "audit-pill " + (audit.missingScoreStudents.length > 0 ? "warn" : "ok");
  pillMissing.textContent = audit.missingScoreStudents.length > 0
    ? `⚠️ 점수 누락 ${audit.missingScoreStudents.length}명`
    : "✅ 전 단원 점수 입력 완료";
  statsRow.appendChild(pillMissing);

  const pillReview = document.createElement("span");
  pillReview.className = "audit-pill " + (audit.needsReviewCount > 0 ? "warn" : "ok");
  pillReview.textContent = audit.needsReviewCount > 0
    ? `🔍 평어·맞춤법 확인 ${audit.needsReviewCount}명`
    : "✅ 평어·맞춤법 검수 통과";
  statsRow.appendChild(pillReview);

  const pillDist = document.createElement("span");
  pillDist.className = "audit-pill";
  pillDist.textContent = formatGradeDistributionText(audit.gradeCounts);
  statsRow.appendChild(pillDist);

  auditPanel.appendChild(statsRow);

  const filterRow = document.createElement("div");
  filterRow.className = "audit-filter-row";

  const filters = [
    { id: "all", label: `전체 보기 (${students.length})` },
    { id: "missing_score", label: `점수 누락만 보기 (${audit.missingScoreStudents.length})` },
    { id: "needs_review", label: `평어·맞춤법 확인만 보기 (${audit.needsReviewCount})` }
  ];

  filters.forEach(f => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "filter-chip-btn" + (currentGridFilter === f.id ? " active" : "");
    btn.textContent = f.label;
    btn.onclick = () => setGridFilter(f.id);
    filterRow.appendChild(btn);
  });

  auditPanel.appendChild(filterRow);

  const missingDetail = document.createElement("div");
  missingDetail.className = "missing-detail-text";
  if (audit.missingScoreStudents.length > 0) {
    const previewList = audit.missingScoreStudents
      .slice(0, 8)
      .map(m => `${m.no}번 ${m.name}(${m.missingUnits.join(", ")})`)
      .join(" / ");
    const extra = audit.missingScoreStudents.length > 8 ? ` 외 ${audit.missingScoreStudents.length - 8}명` : "";
    missingDetail.textContent = `누락 학생: ${previewList}${extra}`;
    auditPanel.appendChild(missingDetail);
  }

  function refreshLiveAuditSummary() {
    const latestScores = (loadJson(STORAGE_KEYS.SCORES_DATA, {}))[sub] || {};
    const nextAudit = summarizeSubjectAudit(units, students, latestScores);

    pillMissing.className = "audit-pill " + (nextAudit.missingScoreStudents.length > 0 ? "warn" : "ok");
    pillMissing.textContent = nextAudit.missingScoreStudents.length > 0
      ? `⚠️ 점수 누락 ${nextAudit.missingScoreStudents.length}명`
      : "✅ 전 단원 점수 입력 완료";

    pillReview.className = "audit-pill " + (nextAudit.needsReviewCount > 0 ? "warn" : "ok");
    pillReview.textContent = nextAudit.needsReviewCount > 0
      ? `🔍 평어·맞춤법 확인 ${nextAudit.needsReviewCount}명`
      : "✅ 평어·맞춤법 검수 통과";

    pillDist.textContent = formatGradeDistributionText(nextAudit.gradeCounts);

    if (nextAudit.missingScoreStudents.length > 0) {
      const previewList = nextAudit.missingScoreStudents
        .slice(0, 8)
        .map(m => `${m.no}번 ${m.name}(${m.missingUnits.join(", ")})`)
        .join(" / ");
      const extra = nextAudit.missingScoreStudents.length > 8 ? ` 외 ${nextAudit.missingScoreStudents.length - 8}명` : "";
      missingDetail.textContent = `누락 학생: ${previewList}${extra}`;
      if (!missingDetail.parentElement) auditPanel.appendChild(missingDetail);
    } else if (missingDetail.parentElement) {
      missingDetail.remove();
    }
  }

  container.appendChild(auditPanel);

  const filteredStudents = students.filter(stu => {
    const rec = subScores[stu.no] || { grades: {}, report: "" };
    const missingUnits = units.filter(u => ![1, 2, 3, 4].includes(Number((rec.grades || {})[u.unitName]))).map(u => u.unitName);
    if (currentGridFilter === "missing_score") {
      return missingUnits.length > 0;
    }
    if (currentGridFilter === "needs_review") {
      return !evaluateReportQuality(rec.report, missingUnits).isOk;
    }
    return true;
  });

  if (filteredStudents.length === 0) {
    const emptyMsg = document.createElement("p");
    emptyMsg.className = "help";
    emptyMsg.style.marginTop = "12px";
    emptyMsg.style.fontWeight = "700";
    emptyMsg.textContent = "선택한 필터 조건에 해당하는 학생이 없습니다. [전체 보기]를 눌러 전체 명렬표로 돌아갈 수 있습니다.";
    container.appendChild(emptyMsg);
    return;
  }

  const wrap = document.createElement("div");
  wrap.className = "grid-wrapper";
  const table = document.createElement("table");
  table.className = "score-table";

  const thead = document.createElement("thead");
  const headTr = document.createElement("tr");
  ["번호", "성명", ...units.map(u => u.unitName), "교과별 종합 평어 (직접 수정 · 실시간 맞춤법/명사형 검수)", "개별 산출"].forEach(hText => {
    const th = document.createElement("th");
    th.textContent = hText;
    headTr.appendChild(th);
  });
  thead.appendChild(headTr);
  table.appendChild(thead);

  const tbody = document.createElement("tbody");
  filteredStudents.forEach((stu, rowIdx) => {
    const tr = document.createElement("tr");
    const stuRecord = subScores[stu.no] || {
      grades: {},
      report: "",
      modified: false,
      manualEdited: false,
      variantOffset: 0
    };

    const tdNo = document.createElement("td");
    tdNo.className = "center";
    tdNo.textContent = stu.no;
    tr.appendChild(tdNo);

    const tdName = document.createElement("td");
    tdName.className = "center";
    tdName.textContent = stu.name;
    if (stuRecord.modified && stuRecord.report) {
      const tag = document.createElement("span");
      tag.className = "modified-tag";
      tag.textContent = "점수수정됨";
      tdName.appendChild(tag);
    }
    tr.appendChild(tdName);

    const qaBadgesWrap = document.createElement("span");
    qaBadgesWrap.className = "qa-badges";

    function updateRowQaBadges(currentGrades, currentReport) {
      const missingNow = units
        .filter(u => ![1, 2, 3, 4].includes(Number((currentGrades || {})[u.unitName])))
        .map(u => u.unitName);
      const qa = evaluateReportQuality(currentReport, missingNow);
      qaBadgesWrap.textContent = "";
      if (qa.isOk) {
        const okBadge = document.createElement("span");
        okBadge.className = "qa-badge ok";
        okBadge.textContent = "검수 통과";
        qaBadgesWrap.appendChild(okBadge);
      } else {
        qa.warnings.forEach(w => {
          const wBadge = document.createElement("span");
          wBadge.className = "qa-badge warn";
          wBadge.textContent = w;
          qaBadgesWrap.appendChild(wBadge);
        });
      }
    }

    units.forEach((u, colIdx) => {
      const tdGrade = document.createElement("td");
      tdGrade.className = "center";
      const inp = document.createElement("input");
      inp.type = "text";
      inp.maxLength = 1;
      inp.className = "grade-input";
      inp.dataset.row = String(rowIdx);
      inp.dataset.col = String(colIdx);

      const savedVal = (stuRecord.grades || {})[u.unitName];
      inp.value = savedVal ? String(savedVal) : "";
      if (!savedVal) {
        inp.classList.add("missing-cell");
      }

      inp.addEventListener("input", () => {
        const v = inp.value.trim();
        if (v !== "" && !["1", "2", "3", "4"].includes(v)) {
          inp.value = "";
          inp.classList.add("missing-cell");
          showStatus("평가 등급은 1(매우잘함), 2(잘함), 3(보통), 4(노력요함) 중 하나만 입력할 수 있습니다.", 2000);
          return;
        }
        inp.classList.toggle("missing-cell", v === "");

        const allScores = loadJson(STORAGE_KEYS.SCORES_DATA, {});
        if (!allScores[sub]) allScores[sub] = {};
        if (!allScores[sub][stu.no]) {
          allScores[sub][stu.no] = { grades: {}, report: "", modified: false, manualEdited: false, variantOffset: 0 };
        }

        const prevVal = allScores[sub][stu.no].grades[u.unitName];
        const nextVal = v === "" ? undefined : Number(v);

        if (prevVal !== nextVal) {
          if (nextVal === undefined) {
            delete allScores[sub][stu.no].grades[u.unitName];
          } else {
            allScores[sub][stu.no].grades[u.unitName] = nextVal;
          }
          allScores[sub][stu.no].modified = true;
          saveJson(STORAGE_KEYS.SCORES_DATA, allScores);
          updateRowQaBadges(allScores[sub][stu.no].grades, editor.value);
          refreshLiveAuditSummary();
        }
      });

      inp.addEventListener("keydown", e => {
        let nextRow = rowIdx;
        let nextCol = colIdx;

        if (e.key === "ArrowUp") {
          e.preventDefault();
          nextRow = Math.max(0, rowIdx - 1);
        } else if (e.key === "ArrowDown" || e.key === "Enter") {
          e.preventDefault();
          nextRow = Math.min(filteredStudents.length - 1, rowIdx + 1);
        } else if (e.key === "ArrowLeft") {
          e.preventDefault();
          if (colIdx > 0) {
            nextCol = colIdx - 1;
          } else if (rowIdx > 0) {
            nextRow = rowIdx - 1;
            nextCol = units.length - 1;
          }
        } else if (e.key === "ArrowRight") {
          e.preventDefault();
          if (colIdx < units.length - 1) {
            nextCol = colIdx + 1;
          } else if (rowIdx < filteredStudents.length - 1) {
            nextRow = rowIdx + 1;
            nextCol = 0;
          }
        } else {
          return;
        }

        const targetInput = tbody.querySelector(`input.grade-input[data-row="${nextRow}"][data-col="${nextCol}"]`);
        if (targetInput) {
          targetInput.focus();
          targetInput.select();
        }
      });

      tdGrade.appendChild(inp);
      tr.appendChild(tdGrade);
    });

    const tdReport = document.createElement("td");
    tdReport.className = "report-cell";

    const editor = document.createElement("textarea");
    editor.className = "report-editor";
    editor.placeholder = "점수를 입력하고 산출하거나, 이곳에 직접 평어를 입력·수정하세요.";
    editor.value = stuRecord.report || "";

    const metaRow = document.createElement("div");
    metaRow.className = "report-meta";

    const statusTag = document.createElement("span");
    if (stuRecord.manualEdited && stuRecord.report) {
      statusTag.className = "manual-tag";
      statusTag.textContent = "직접 수정됨 (자동 저장)";
    } else {
      statusTag.textContent = stuRecord.report ? "자동 산출됨 (클릭하여 수정 가능)" : "";
    }

    const rightMeta = document.createElement("div");
    rightMeta.style.display = "flex";
    rightMeta.style.alignItems = "center";
    rightMeta.style.gap = "8px";

    const charCountSpan = document.createElement("span");
    charCountSpan.textContent = `글자 수: ${(stuRecord.report || "").length}자`;

    updateRowQaBadges(stuRecord.grades, stuRecord.report);
    rightMeta.appendChild(qaBadgesWrap);
    rightMeta.appendChild(charCountSpan);

    editor.addEventListener("input", () => {
      autoResizeTextarea(editor);
      const newText = editor.value;
      charCountSpan.textContent = `글자 수: ${newText.length}자`;

      const allScores = loadJson(STORAGE_KEYS.SCORES_DATA, {});
      if (!allScores[sub]) allScores[sub] = {};
      if (!allScores[sub][stu.no]) {
        allScores[sub][stu.no] = { grades: {}, report: "", modified: false, manualEdited: false, variantOffset: 0 };
      }
      allScores[sub][stu.no].report = newText;
      allScores[sub][stu.no].manualEdited = newText.trim().length > 0;
      allScores[sub][stu.no].modified = false;
      saveJson(STORAGE_KEYS.SCORES_DATA, allScores);

      if (newText.trim().length > 0) {
        statusTag.className = "manual-tag";
        statusTag.textContent = "직접 수정됨 (자동 저장)";
      } else {
        statusTag.className = "";
        statusTag.textContent = "";
      }
      updateRowQaBadges(allScores[sub][stu.no].grades, newText);
      refreshLiveAuditSummary();
    });

    metaRow.appendChild(statusTag);
    metaRow.appendChild(rightMeta);
    tdReport.appendChild(editor);
    tdReport.appendChild(metaRow);
    tr.appendChild(tdReport);

    const tdAction = document.createElement("td");
    tdAction.className = "center";
    const singleBtn = document.createElement("button");
    singleBtn.className = "mini-btn";
    singleBtn.textContent = "재산출";
    singleBtn.title = `${stu.name} 학생의 평어만 새로 산출합니다`;
    singleBtn.onclick = () => handleRegenerateSingleStudent(sub, stu);
    tdAction.appendChild(singleBtn);
    tr.appendChild(tdAction);

    tbody.appendChild(tr);

    requestAnimationFrame(() => autoResizeTextarea(editor));
  });

  table.appendChild(tbody);
  wrap.appendChild(table);
  container.appendChild(wrap);
}

function handlePasteScoresPrompt() {
  const sub = document.getElementById("activeSubjectSelect").value;
  const mainDb = loadJson(STORAGE_KEYS.MAIN_DB, {});
  const students = loadJson(STORAGE_KEYS.STUDENTS, []);
  if (!sub || !mainDb[sub] || students.length === 0) {
    return alert("먼저 학생 명렬표와 과목 DB를 등록해 주세요.");
  }

  const units = mainDb[sub];
  const pasted = prompt(
    `[${sub}] 과목의 단원 점수 열(${units.map(u => u.unitName).join(", ")})을 엑셀에서 복사(Ctrl+C)한 뒤 아래에 붙여넣으세요.\n` +
    `(총 ${students.length}명 순서대로 탭으로 구분된 1~4 숫자)`
  );
  if (!pasted) return;

  const lines = pasted.split(/\r?\n/).filter(l => l.trim().length > 0);
  const allScores = loadJson(STORAGE_KEYS.SCORES_DATA, {});
  if (!allScores[sub]) allScores[sub] = {};

  let appliedRows = 0;
  for (let r = 0; r < Math.min(lines.length, students.length); r++) {
    const stu = students[r];
    const cols = lines[r].split("\t");
    if (!allScores[sub][stu.no]) {
      allScores[sub][stu.no] = { grades: {}, report: "", modified: false, manualEdited: false, variantOffset: 0 };
    }
    units.forEach((u, uIdx) => {
      const val = String(cols[uIdx] || "").trim();
      const parsedGrade = parseNeisGradeValue(val);
      if (parsedGrade !== null) {
        allScores[sub][stu.no].grades[u.unitName] = parsedGrade;
        allScores[sub][stu.no].modified = true;
      }
    });
    appliedRows++;
  }

  saveJson(STORAGE_KEYS.SCORES_DATA, allScores);
  handleSelectSubjectTab();
  showStatus(`[${sub}] ${appliedRows}명의 점수가 반영되었습니다.`, 3000);
}

function buildStudentSentence(units, studentNo, gradesObj, variantOffset) {
  const unitCount = units.length;
  const scores = [];

  units.forEach((uObj, tabUnitIdx) => {
    const val = Number((gradesObj || {})[uObj.unitName]);
    if ([1, 2, 3, 4].includes(val)) {
      scores.push({ tabUnitIdx, grade: val });
    }
  });

  if (scores.length === 0) return "";

  const mod = studentNo % 3;
  let priorityOrder = [];
  if (unitCount === 4) {
    if (mod === 1) priorityOrder = [0, 1, 2, 3];
    else if (mod === 2) priorityOrder = [1, 2, 3, 0];
    else priorityOrder = [2, 3, 0, 1];
  } else if (unitCount === 3) {
    if (mod === 1) priorityOrder = [0, 1, 2];
    else if (mod === 2) priorityOrder = [1, 2, 0];
    else priorityOrder = [2, 0, 1];
  } else {
    for (let i = 0; i < unitCount; i++) {
      priorityOrder.push((i + (studentNo - 1)) % unitCount);
    }
  }

  scores.sort((a, b) => {
    if (a.grade !== b.grade) return a.grade - b.grade;
    return priorityOrder.indexOf(a.tabUnitIdx) - priorityOrder.indexOf(b.tabUnitIdx);
  });

  const pickCount = unitCount === 1 ? 1 : Math.min(2, scores.length);
  const selected = scores.slice(0, pickCount);
  selected.sort((a, b) => a.tabUnitIdx - b.tabUnitIdx);

  const offset = Number(variantOffset) || 0;
  const sentences = selected.map(item => {
    const bank = units[item.tabUnitIdx].phrases[String(item.grade)] || [];
    if (bank.length === 0) return "";
    const idx = ((studentNo - 1) + offset) % bank.length;
    let single = String(bank[idx] || "").trim();
    const m = single.match(/^(.+?(?:함|임))\.(?:\s+.+)?$/);
    if (m) {
      single = m[1] + ".";
    }
    return single;
  }).filter(Boolean);

  return sentences.join(" ");
}

function handleRegenerateSingleStudent(subjectName, stu) {
  const mainDb = loadJson(STORAGE_KEYS.MAIN_DB, {});
  const allScores = loadJson(STORAGE_KEYS.SCORES_DATA, {});
  const units = mainDb[subjectName] || [];
  if (units.length === 0) return;

  if (!allScores[subjectName]) allScores[subjectName] = {};
  if (!allScores[subjectName][stu.no]) {
    allScores[subjectName][stu.no] = { grades: {}, report: "", modified: false, manualEdited: false, variantOffset: 0 };
  }

  const record = allScores[subjectName][stu.no];
  if (!record.modified && record.report) {
    record.variantOffset = ((Number(record.variantOffset) || 0) + 1);
  }

  const newReport = buildStudentSentence(units, Number(stu.no), record.grades, record.variantOffset);
  if (!newReport) {
    return alert(`${stu.no}번 ${stu.name} 학생의 단원 점수가 입력되지 않았습니다. 1~4 등급을 먼저 입력해 주세요.`);
  }

  record.report = newReport;
  record.modified = false;
  record.manualEdited = false;
  saveJson(STORAGE_KEYS.SCORES_DATA, allScores);

  handleSelectSubjectTab();
  showReportBox([`✅ [${subjectName}] ${stu.no}번 ${stu.name} 학생의 평어가 새로 산출되었습니다.`]);
}

function computeSubjectReports(subjectName, allowForceOverwrite) {
  const mainDb = loadJson(STORAGE_KEYS.MAIN_DB, {});
  const students = loadJson(STORAGE_KEYS.STUDENTS, []);
  const allScores = loadJson(STORAGE_KEYS.SCORES_DATA, {});

  const units = mainDb[subjectName] || [];
  if (units.length === 0 || students.length === 0) return { written: 0, preserved: 0 };

  if (!allScores[subjectName]) allScores[subjectName] = {};
  let written = 0;
  let preserved = 0;

  students.forEach(stu => {
    const studentNo = Number(stu.no);
    if (!allScores[subjectName][studentNo]) {
      allScores[subjectName][studentNo] = { grades: {}, report: "", modified: false, manualEdited: false, variantOffset: 0 };
    }
    const record = allScores[subjectName][studentNo];
    const existingReport = String(record.report || "").trim();
    const isScoreModified = Boolean(record.modified);

    if (existingReport !== "" && !isScoreModified && !allowForceOverwrite) {
      preserved++;
      return;
    }

    if (allowForceOverwrite && existingReport !== "") {
      record.variantOffset = (Number(record.variantOffset) || 0) + 1;
    }

    const newReport = buildStudentSentence(units, studentNo, record.grades, record.variantOffset);
    if (!newReport) {
      if (allowForceOverwrite || isScoreModified) {
        record.report = "";
        record.modified = false;
        record.manualEdited = false;
      }
      return;
    }

    record.report = newReport;
    record.modified = false;
    record.manualEdited = false;
    written++;
  });

  saveJson(STORAGE_KEYS.SCORES_DATA, allScores);
  return { written, preserved };
}

function handleGenerateCurrentSubjectReport() {
  const sub = document.getElementById("activeSubjectSelect").value;
  if (!sub) return alert("과목을 먼저 선택해 주세요.");

  const mainDb = loadJson(STORAGE_KEYS.MAIN_DB, {});
  const students = loadJson(STORAGE_KEYS.STUDENTS, []);
  const allScores = loadJson(STORAGE_KEYS.SCORES_DATA, {});
  const subScores = allScores[sub] || {};

  const hasExistingReports = students.some(stu => {
    const rec = subScores[stu.no];
    return rec && String(rec.report || "").trim() !== "";
  });

  let allowForceOverwrite = false;
  if (hasExistingReports && (mainDb[sub] || []).length > 0) {
    allowForceOverwrite = confirm(
      `[${sub}] 과목에 이미 작성된 평어가 있습니다.\n\n` +
      `기존·직접 수정된 평어까지 새 문장으로 전부 다시 산출할까요?\n` +
      `• [확인]: 점수 미수정·직접 수정 문장까지 모두 새로 산출\n` +
      `• [취소]: 점수가 바뀐 학생·미작성 학생만 산출하고 기존 평어 유지`
    );
  }

  const res = computeSubjectReports(sub, allowForceOverwrite);
  handleSelectSubjectTab();
  showReportBox([`✅ [${sub}] 평어 산출 완료: 새로 기록·갱신 ${res.written}명 / 기존·직접 수정 평어 유지 ${res.preserved}명`]);
}

function handleGenerateAllReports() {
  const mainDb = loadJson(STORAGE_KEYS.MAIN_DB, {});
  const subjects = Object.keys(mainDb);
  if (subjects.length === 0) return alert("등록된 과목 DB가 없습니다.");
  const lines = [];
  subjects.forEach(sub => {
    const res = computeSubjectReports(sub, false);
    lines.push(`✅ [${sub}] 새로 기록·갱신 ${res.written}명 / 기존·직접 수정 평어 유지 ${res.preserved}명`);
  });
  handleSelectSubjectTab();
  showReportBox(lines);
}

function showReportBox(lines) {
  const box = document.getElementById("reportResultBox");
  box.textContent = "";
  box.style.display = "block";
  lines.forEach(line => {
    const div = document.createElement("div");
    div.style.fontSize = "13.5px";
    div.style.fontWeight = "600";
    div.style.marginBottom = "4px";
    div.textContent = line;
    box.appendChild(div);
  });
}

// ==========================================================================
// 엑셀(.xlsx) 내보내기: 현재 과목만 선택 내보내기 + 전과목 통합 내보내기
// ==========================================================================
function buildStyledSubjectSheet(wb, sub, sIdx, units, students, subScores, usedSheetNames, headerColors, thinBorder, mediumBottomBorder) {
  const header = ["번호", "성명", ...units.map(u => u.unitName), "교과별 종합 평어"];
  const totalCols = header.length;
  const rows = [header];

  students.forEach(stu => {
    const rec = subScores[stu.no] || { grades: {}, report: "" };
    const gradeCells = units.map(u => (rec.grades && rec.grades[u.unitName]) ? rec.grades[u.unitName] : "");
    rows.push([stu.no, stu.name, ...gradeCells, rec.report || ""]);
  });

  const ws = XLSX.utils.aoa_to_sheet(rows);
  const headerBg = headerColors[sIdx % headerColors.length];

  for (let c = 0; c < totalCols; c++) {
    const cellRef = XLSX.utils.encode_cell({ r: 0, c: c });
    if (!ws[cellRef]) continue;
    ws[cellRef].s = {
      fill: { fgColor: { rgb: headerBg } },
      font: { name: "맑은 고딕", sz: 11, bold: true, color: { rgb: "FFFFFF" } },
      alignment: { horizontal: "center", vertical: "center", wrapText: true },
      border: mediumBottomBorder
    };
  }

  for (let r = 1; r <= students.length; r++) {
    const isEvenRow = (r % 2 === 0);
    const rowBg = isEvenRow ? "F8FAFC" : "FFFFFF";

    for (let c = 0; c < totalCols; c++) {
      const cellRef = XLSX.utils.encode_cell({ r: r, c: c });
      if (!ws[cellRef]) ws[cellRef] = { t: "s", v: "" };

      const isReportCol = (c === totalCols - 1);
      const isNameCol = (c === 1);

      ws[cellRef].s = {
        fill: { fgColor: { rgb: isReportCol ? (isEvenRow ? "FFFDF5" : "FFFFFF") : rowBg } },
        font: {
          name: "맑은 고딕",
          sz: 10.5,
          bold: isNameCol,
          color: { rgb: "1E293B" }
        },
        alignment: {
          horizontal: isReportCol ? "left" : "center",
          vertical: "center",
          wrapText: isReportCol
        },
        border: thinBorder
      };
    }
  }

  ws["!cols"] = [
    { wch: 7 },
    { wch: 11 },
    ...units.map(() => ({ wch: 22 })),
    { wch: 80 }
  ];

  const rowHeights = [{ hpt: 30 }];
  for (let r = 1; r <= students.length; r++) {
    const reportText = String(rows[r][totalCols - 1] || "");
    const estimatedLines = Math.max(2, Math.ceil(reportText.length / 46));
    rowHeights.push({ hpt: Math.max(36, estimatedLines * 18) });
  }
  ws["!rows"] = rowHeights;

  let safeSheetName = sub.replace(/[\\/?*\[\]:]/g, "_").slice(0, 31) || `과목_${sIdx + 1}`;
  while (usedSheetNames.has(safeSheetName)) {
    safeSheetName = safeSheetName.slice(0, 28) + "_" + (sIdx + 1);
  }
  usedSheetNames.add(safeSheetName);
  XLSX.utils.book_append_sheet(wb, ws, safeSheetName);
}

function handleDownloadCurrentSubjectExcel() {
  const sub = document.getElementById("activeSubjectSelect").value;
  const mainDb = loadJson(STORAGE_KEYS.MAIN_DB, {});
  const students = loadJson(STORAGE_KEYS.STUDENTS, []);
  const allScores = loadJson(STORAGE_KEYS.SCORES_DATA, {});

  if (!sub || !mainDb[sub] || students.length === 0) {
    return alert("내보낼 현재 과목 또는 학생 명렬표 데이터가 없습니다.");
  }

  const headerColors = ["5C6BC0", "26A69A", "66BB6A", "FFA726", "EF5350", "AB47BC", "29B6F6", "8D6E63", "78909C"];
  const thinBorder = {
    top: { style: "thin", color: { rgb: "CBD5E1" } },
    bottom: { style: "thin", color: { rgb: "CBD5E1" } },
    left: { style: "thin", color: { rgb: "CBD5E1" } },
    right: { style: "thin", color: { rgb: "CBD5E1" } }
  };
  const mediumBottomBorder = {
    top: { style: "thin", color: { rgb: "242138" } },
    bottom: { style: "medium", color: { rgb: "242138" } },
    left: { style: "thin", color: { rgb: "242138" } },
    right: { style: "thin", color: { rgb: "242138" } }
  };

  const wb = XLSX.utils.book_new();
  const usedSheetNames = new Set();
  buildStyledSubjectSheet(wb, sub, 0, mainDb[sub], students, allScores[sub] || {}, usedSheetNames, headerColors, thinBorder, mediumBottomBorder);

  const termLabel = (localStorage.getItem(STORAGE_KEYS.TERM_LABEL) || "").trim();
  const safeSubFile = sub.replace(/[\\/?*\[\]:\s]+/g, "_");
  const fileName = (termLabel ? termLabel.replace(/\s+/g, "_") + "_" : "") + `${safeSubFile}_교과평어.xlsx`;
  XLSX.writeFile(wb, fileName);
  showStatus(`[${sub}] 과목 엑셀 파일(${fileName})을 저장했습니다.`, 4000);
}

function handleDownloadExcel() {
  const mainDb = loadJson(STORAGE_KEYS.MAIN_DB, {});
  const students = loadJson(STORAGE_KEYS.STUDENTS, []);
  const allScores = loadJson(STORAGE_KEYS.SCORES_DATA, {});
  const subjects = Object.keys(mainDb);

  if (subjects.length === 0 || students.length === 0) {
    return alert("내보낼 학생 명렬표 또는 과목 데이터가 없습니다.");
  }

  const headerColors = [
    "5C6BC0", "26A69A", "66BB6A", "FFA726", "EF5350",
    "AB47BC", "29B6F6", "8D6E63", "78909C"
  ];

  const thinBorder = {
    top: { style: "thin", color: { rgb: "CBD5E1" } },
    bottom: { style: "thin", color: { rgb: "CBD5E1" } },
    left: { style: "thin", color: { rgb: "CBD5E1" } },
    right: { style: "thin", color: { rgb: "CBD5E1" } }
  };

  const mediumBottomBorder = {
    top: { style: "thin", color: { rgb: "242138" } },
    bottom: { style: "medium", color: { rgb: "242138" } },
    left: { style: "thin", color: { rgb: "242138" } },
    right: { style: "thin", color: { rgb: "242138" } }
  };

  const wb = XLSX.utils.book_new();

  const summaryHeader = ["번호", "성명", ...subjects];
  const summaryTotalCols = summaryHeader.length;
  const summaryRows = [summaryHeader];

  students.forEach(stu => {
    const subjectReports = subjects.map(sub => {
      const rec = (allScores[sub] && allScores[sub][stu.no]) ? allScores[sub][stu.no] : { report: "" };
      return rec.report || "";
    });
    summaryRows.push([stu.no, stu.name, ...subjectReports]);
  });

  const summaryWs = XLSX.utils.aoa_to_sheet(summaryRows);

  for (let c = 0; c < summaryTotalCols; c++) {
    const cellRef = XLSX.utils.encode_cell({ r: 0, c: c });
    if (!summaryWs[cellRef]) continue;
    summaryWs[cellRef].s = {
      fill: { fgColor: { rgb: "3949AB" } },
      font: { name: "맑은 고딕", sz: 11, bold: true, color: { rgb: "FFFFFF" } },
      alignment: { horizontal: "center", vertical: "center", wrapText: true },
      border: mediumBottomBorder
    };
  }

  for (let r = 1; r <= students.length; r++) {
    const isEvenRow = (r % 2 === 0);
    const rowBg = isEvenRow ? "F8FAFC" : "FFFFFF";

    for (let c = 0; c < summaryTotalCols; c++) {
      const cellRef = XLSX.utils.encode_cell({ r: r, c: c });
      if (!summaryWs[cellRef]) summaryWs[cellRef] = { t: "s", v: "" };
      const isSubjectCol = (c >= 2);
      const isNameCol = (c === 1);

      summaryWs[cellRef].s = {
        fill: { fgColor: { rgb: isSubjectCol ? (isEvenRow ? "FFFDF5" : "FFFFFF") : rowBg } },
        font: {
          name: "맑은 고딕",
          sz: 10.5,
          bold: isNameCol,
          color: { rgb: "1E293B" }
        },
        alignment: {
          horizontal: isSubjectCol ? "left" : "center",
          vertical: "center",
          wrapText: isSubjectCol
        },
        border: thinBorder
      };
    }
  }

  summaryWs["!cols"] = [
    { wch: 7 },
    { wch: 11 },
    ...subjects.map(() => ({ wch: 52 }))
  ];

  const summaryRowHeights = [{ hpt: 32 }];
  for (let r = 1; r <= students.length; r++) {
    let maxLines = 2;
    for (let c = 2; c < summaryTotalCols; c++) {
      const txt = String(summaryRows[r][c] || "");
      const lines = Math.ceil(txt.length / 30);
      if (lines > maxLines) maxLines = lines;
    }
    summaryRowHeights.push({ hpt: Math.max(42, maxLines * 18) });
  }
  summaryWs["!rows"] = summaryRowHeights;

  XLSX.utils.book_append_sheet(wb, summaryWs, "전과목_한눈에_보기");

  const usedSheetNames = new Set(["전과목_한눈에_보기"]);

  subjects.forEach((sub, sIdx) => {
    buildStyledSubjectSheet(wb, sub, sIdx, mainDb[sub], students, allScores[sub] || {}, usedSheetNames, headerColors, thinBorder, mediumBottomBorder);
  });

  const termLabel = (localStorage.getItem(STORAGE_KEYS.TERM_LABEL) || "").trim();
  const fileName = (termLabel ? termLabel.replace(/\s+/g, "_") + "_" : "") + "민주쌤_교과별_종합평어.xlsx";
  XLSX.writeFile(wb, fileName);
  showStatus(`엑셀 파일(${fileName})에 [전과목_한눈에_보기] 및 과목별 시트가 저장되었습니다.`, 4000);
}
