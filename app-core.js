// ==========================================================================
// 상수 및 로컬 스토리지 키 정의
// ==========================================================================
const MODEL_PRIORITY = [
  "gemini-2.5-flash-lite",
  "gemini-3.5-flash-lite",
  "gemini-2.5-flash",
  "gemini-3.8-flash",
  "gemini-flash-latest"
];
const TARGET_COUNTS = { "1": 25, "2": 15, "3": 5, "4": 5 };
const GRADE_LABELS = {
  "1": "매우잘함",
  "2": "잘함",
  "3": "보통",
  "4": "노력요함"
};
const FORBIDDEN_WORDS = [
  "완벽", "동학년 대비", "탁월", "영재성", "단연",
  "최고", "전문가 수준", "무척", "실수없이", "실수 없이"
];

const STORAGE_KEYS = {
  API_KEY: "pyeongeo_standalone_api_key",
  TERM_LABEL: "pyeongeo_standalone_term_label",
  STUDENTS: "pyeongeo_standalone_students",
  MAIN_DB: "pyeongeo_standalone_main_db",
  ACTIVE_JOB: "pyeongeo_standalone_active_job",
  SCORES_DATA: "pyeongeo_standalone_scores"
};

let classifiedItems = [];
let currentJobId = "";
let isGenerating = false;
let selectedEvalFile = null;
let phraseEditorState = { subject: "", unitIdx: 0, grade: "1" };

// ==========================================================================
// 3단계 드롭다운 메뉴 및 사용 설명서 모달 제어
// ==========================================================================
function toggleStep3Dropdown(menuId, event) {
  if (event) event.stopPropagation();
  const targetMenu = document.getElementById(menuId);
  const isCurrentlyOpen = targetMenu && targetMenu.classList.contains("open");
  closeAllStep3Dropdowns();
  if (targetMenu && !isCurrentlyOpen) {
    targetMenu.classList.add("open");
  }
}

function closeAllStep3Dropdowns() {
  document.querySelectorAll(".dropdown-menu.open").forEach(menu => {
    menu.classList.remove("open");
  });
}

document.addEventListener("click", e => {
  if (!e.target.closest(".dropdown-group")) {
    closeAllStep3Dropdowns();
  }
});

function openGuideModal() {
  document.getElementById("guideModalBackdrop").classList.add("open");
}

function closeGuideModal() {
  document.getElementById("guideModalBackdrop").classList.remove("open");
}

function handleBackdropClick(event) {
  if (event.target.id === "guideModalBackdrop") {
    closeGuideModal();
  }
}

document.addEventListener("keydown", e => {
  if (e.key === "Escape") {
    closeGuideModal();
    closePhraseModal();
  }
});

// ==========================================================================
// 유틸리티 및 스토리지 접근
// ==========================================================================
function loadJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch (e) {
    return fallback;
  }
}

function saveJson(key, value) {
  localStorage.setItem(key, JSON.stringify(value));
}

function sanitizeErrorMessage(rawMsg) {
  let msg = String(rawMsg || "");
  msg = msg.replace(/AIza[0-9A-Za-z\-_]{10,}/g, "[REDACTED_KEY]");
  msg = msg.replace(/key=[^&\s"']+/gi, "key=[REDACTED]");
  return msg;
}

function showStatus(msg, duration = 0) {
  const bar = document.getElementById("statusBar");
  bar.textContent = msg;
  bar.style.display = "block";
  if (duration > 0) {
    setTimeout(() => { bar.style.display = "none"; }, duration);
  }
}

function hideStatus() {
  document.getElementById("statusBar").style.display = "none";
}

function switchStuTab(mode) {
  document.getElementById("stuTextPane").style.display = mode === "text" ? "block" : "none";
  document.getElementById("stuFilePane").style.display = mode === "file" ? "block" : "none";
  document.getElementById("stuTabTextBtn").classList.toggle("active", mode === "text");
  document.getElementById("stuTabFileBtn").classList.toggle("active", mode === "file");
}

function switchEvalTab(mode) {
  document.getElementById("evalTextPane").style.display = mode === "text" ? "block" : "none";
  document.getElementById("evalFilePane").style.display = mode === "file" ? "block" : "none";
  document.getElementById("evalTabTextBtn").classList.toggle("active", mode === "text");
  document.getElementById("evalTabFileBtn").classList.toggle("active", mode === "file");
}

function setAllActionLocks(locked) {
  document.getElementById("classifyTextBtn").disabled = locked;
  document.getElementById("classifyFileBtn").disabled = locked;
  document.getElementById("startGenBtn").disabled = locked;
  document.getElementById("retryFailedBtn").disabled = locked;
  document.getElementById("commitDbBtn").disabled = locked;
  document.getElementById("discardStagingBtn").disabled = locked;
  document.getElementById("resumeJobBtn").disabled = locked;
  document.getElementById("discardServerJobBtn").disabled = locked;
  const selAll = document.getElementById("selectAllStagingCheck");
  if (selAll) selAll.disabled = locked;
  document.querySelectorAll(".staging-sub-check").forEach(cb => {
    cb.disabled = locked ? true : (cb.dataset.complete !== "true");
  });
}

function setupDropZone(zoneId, onFileDropped) {
  const zone = document.getElementById(zoneId);
  if (!zone) return;
  ["dragenter", "dragover"].forEach(evtName => {
    zone.addEventListener(evtName, e => {
      e.preventDefault();
      e.stopPropagation();
      zone.classList.add("dragover");
    });
  });
  ["dragleave", "drop"].forEach(evtName => {
    zone.addEventListener(evtName, e => {
      e.preventDefault();
      e.stopPropagation();
      zone.classList.remove("dragover");
    });
  });
  zone.addEventListener("drop", e => {
    const files = e.dataTransfer && e.dataTransfer.files;
    if (files && files.length > 0) {
      onFileDropped(Array.from(files), files[0]);
    }
  });
}

// ==========================================================================
// 초기화 및 화면 렌더링
// ==========================================================================
window.onload = function() {
  setupDropZone("studentDropZone", (_fileList, firstFile) => processStudentFile(firstFile));
  setupDropZone("evalDropZone", (_fileList, firstFile) => setEvalFileSelection(firstFile));
  setupDropZone("neisScoreDropZone", fileList => processNeisScoreFiles(fileList));
  ensurePhraseModalElement();
  refreshAllViews();
};

function refreshAllViews() {
  const termLabel = localStorage.getItem(STORAGE_KEYS.TERM_LABEL) || "";
  document.getElementById("termLabelInput").value = termLabel;
  document.getElementById("termBadge").textContent = termLabel || "학기 미지정";

  const hasKey = Boolean(localStorage.getItem(STORAGE_KEYS.API_KEY));
  const apiBadge = document.getElementById("apiStatus");
  if (hasKey) {
    apiBadge.textContent = "API 키 저장됨";
    apiBadge.style.background = "#bcebd8";
  } else {
    apiBadge.textContent = "API 키 미등록";
    apiBadge.style.background = "#ffc0ac";
  }

  const students = loadJson(STORAGE_KEYS.STUDENTS, []);
  renderStudents(students);

  const mainDb = loadJson(STORAGE_KEYS.MAIN_DB, {});
  renderMainSubjects(mainDb);
  renderSubjectDropdown(mainDb);

  const activeJob = loadJson(STORAGE_KEYS.ACTIVE_JOB, null);
  const resumeBanner = document.getElementById("resumeJobBanner");
  if (!currentJobId && activeJob && activeJob.jobId && Array.isArray(activeJob.manifest) && activeJob.manifest.length > 0) {
    resumeBanner.style.display = "block";
    document.getElementById("resumeJobTitle").textContent =
      `미반영 활성 작업(${activeJob.jobId})이 남아 있습니다. (잔여 단원 ${activeJob.manifest.length}개)`;
  } else {
    resumeBanner.style.display = "none";
  }

  if (currentJobId && activeJob && activeJob.jobId === currentJobId) {
    renderStagingJob(evaluateActiveJob(activeJob));
  } else {
    renderStagingJob(null);
  }

  handleSelectSubjectTab();
}

// ==========================================================================
// 0단계: 학기 표기, 백업/복원(임시 작업 포함), 새 학기 리셋, API 키
// ==========================================================================
function handleSaveTermLabel() {
  const val = document.getElementById("termLabelInput").value.trim();
  localStorage.setItem(STORAGE_KEYS.TERM_LABEL, val);
  document.getElementById("termBadge").textContent = val || "학기 미지정";
  showStatus("학년도·학기 표기가 저장되었습니다.", 2500);
}

function handleNewTermReset() {
  if (isGenerating) {
    return alert("현재 평어 생성이 진행 중입니다. 생성이 끝난 뒤 리셋해 주세요.");
  }

  const currentTerm = localStorage.getItem(STORAGE_KEYS.TERM_LABEL) || "현재 학기";
  const confirmMsg =
    `[${currentTerm}] 데이터를 초기화하고 새 학기를 시작하시겠습니까?\n\n` +
    `• 삭제 항목: 학기 표기, 학생 명렬표, 평가도구 평어 DB, 평가 점수 및 산출된 평어, 임시 작업\n` +
    `• 유지 항목: 저장된 Gemini API 키 (재입력 불필요)\n\n` +
    `※ 이번 학기 자료 보관이 필요하다면 먼저 [💾 백업]이나 [엑셀 다운로드]를 실행해 주세요.`;

  if (!confirm(confirmMsg)) return;

  localStorage.removeItem(STORAGE_KEYS.TERM_LABEL);
  localStorage.removeItem(STORAGE_KEYS.STUDENTS);
  localStorage.removeItem(STORAGE_KEYS.MAIN_DB);
  localStorage.removeItem(STORAGE_KEYS.ACTIVE_JOB);
  localStorage.removeItem(STORAGE_KEYS.SCORES_DATA);

  classifiedItems = [];
  currentJobId = "";
  selectedEvalFile = null;

  document.getElementById("studentTextInput").value = "";
  document.getElementById("evalTextInput").value = "";
  document.getElementById("evalFileLabel").textContent = "여기로 평가도구 파일(.hwp, .hwpx, .pdf, .txt)을 드래그하거나 클릭하여 선택하세요";
  document.getElementById("progressBox").style.display = "none";
  document.getElementById("reportResultBox").style.display = "none";

  renderClassificationReview();
  refreshAllViews();

  const termInput = document.getElementById("termLabelInput");
  termInput.focus();
  showStatus("새 학기 리셋이 완료되었습니다! 새 학년도·학기를 입력하고 시작해 주세요. (API 키는 유지됨)", 4500);
}

function handleExportBackupJson() {
  const activeJob = loadJson(STORAGE_KEYS.ACTIVE_JOB, null);
  const backupObj = {
    exportedAt: new Date().toISOString(),
    termLabel: localStorage.getItem(STORAGE_KEYS.TERM_LABEL) || "",
    students: loadJson(STORAGE_KEYS.STUDENTS, []),
    mainDb: loadJson(STORAGE_KEYS.MAIN_DB, {}),
    scores: loadJson(STORAGE_KEYS.SCORES_DATA, {}),
    activeJob: activeJob
  };
  const blob = new Blob([JSON.stringify(backupObj, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  const prefix = backupObj.termLabel ? backupObj.termLabel.replace(/\s+/g, "_") + "_" : "";
  a.href = URL.createObjectURL(blob);
  a.download = `${prefix}민주쌤_교과평어_데이터백업.json`;
  a.click();
  URL.revokeObjectURL(a.href);
  showStatus(activeJob ? "명렬표·DB·점수 및 미반영 임시 작업까지 백업했습니다." : "백업 파일을 저장했습니다.", 3500);
}

function handleImportBackupJson(event) {
  const file = event.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = function(e) {
    try {
      const parsed = JSON.parse(e.target.result);
      const hasActive = Boolean(parsed.activeJob && parsed.activeJob.jobId);
      if (!confirm(`선택한 백업 파일로 데이터를 복원하시겠습니까?${hasActive ? "\n(미반영 임시 작업도 함께 복원됩니다.)" : ""}`)) return;

      if (parsed.termLabel !== undefined) localStorage.setItem(STORAGE_KEYS.TERM_LABEL, parsed.termLabel);
      if (Array.isArray(parsed.students)) saveJson(STORAGE_KEYS.STUDENTS, parsed.students);
      if (parsed.mainDb && typeof parsed.mainDb === "object") saveJson(STORAGE_KEYS.MAIN_DB, parsed.mainDb);
      if (parsed.scores && typeof parsed.scores === "object") saveJson(STORAGE_KEYS.SCORES_DATA, parsed.scores);

      if (hasActive) {
        saveJson(STORAGE_KEYS.ACTIVE_JOB, parsed.activeJob);
        currentJobId = "";
        classifiedItems = [];
      } else {
        localStorage.removeItem(STORAGE_KEYS.ACTIVE_JOB);
        currentJobId = "";
        classifiedItems = [];
      }

      renderClassificationReview();
      refreshAllViews();
      showStatus(hasActive ? "백업 및 미반영 임시 작업을 복원했습니다. [기존 작업 이어받기]를 눌러 계속하세요." : "백업 파일에서 데이터를 복원했습니다.", 4000);
    } catch (err) {
      alert("백업 파일 형식이 올바르지 않습니다: " + err.message);
    } finally {
      event.target.value = "";
    }
  };
  reader.readAsText(file);
}

function handleSaveApiKey() {
  const key = document.getElementById("apiKeyInput").value.trim();
  if (!key) return alert("API 키를 입력해 주세요.");
  localStorage.setItem(STORAGE_KEYS.API_KEY, key);
  document.getElementById("apiKeyInput").value = "";
  refreshAllViews();
  showStatus("API 키가 내 브라우저에 안전하게 저장되었습니다.", 3000);
}

async function handleTestApiConnection() {
  const apiKey = localStorage.getItem(STORAGE_KEYS.API_KEY);
  const testBadge = document.getElementById("apiTestStatus");
  const btn = document.getElementById("testApiBtn");

  testBadge.style.display = "inline-block";
  if (!apiKey) {
    testBadge.style.background = "#ffc0ac";
    testBadge.textContent = "[키·권한 오류] 저장된 API 키가 없습니다.";
    return;
  }

  btn.disabled = true;
  testBadge.style.background = "#ffcb46";
  testBadge.textContent = "연결 테스트 중...";

  let lastStatusBadgeText = "[응답 오류] 연결에 실패했습니다.";
  try {
    for (const modelName of MODEL_PRIORITY) {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelName)}:generateContent?key=${encodeURIComponent(apiKey)}`;
      try {
        const res = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ parts: [{ text: "OK" }] }],
            generationConfig: { maxOutputTokens: 4, temperature: 0 }
          })
        });

        let errMsg = "";
        if (!res.ok) {
          try {
            const errJson = await res.json();
            errMsg = sanitizeErrorMessage(errJson.error ? errJson.error.message : "");
          } catch (e) {}
        }

        if (res.ok) {
          testBadge.style.background = "#bcebd8";
          testBadge.textContent = `연결 테스트 성공 (${modelName})`;
          return;
        } else if (res.status === 400 || res.status === 401 || res.status === 403) {
          testBadge.style.background = "#ffc0ac";
          testBadge.textContent = "[키·권한 오류] API 키가 유효하지 않거나 권한이 없습니다.";
          return;
        } else if (res.status === 429) {
          lastStatusBadgeText = `[호출 한도 초과] (${modelName}) 잠시 후 다시 테스트해 주세요.`;
        } else if (res.status === 404 || /model|not found|supported/i.test(errMsg)) {
          lastStatusBadgeText = `[모델 오류] (${modelName}) 다음 모델로 확인 중...`;
        } else {
          lastStatusBadgeText = `[응답 오류] HTTP ${res.status} (${modelName})`;
        }
      } catch (e) {
        lastStatusBadgeText = "[네트워크 오류] 인터넷 연결을 확인해 주세요.";
      }
    }
    testBadge.style.background = "#ffc0ac";
    testBadge.textContent = lastStatusBadgeText;
  } finally {
    btn.disabled = false;
  }
}

// ==========================================================================
// 1단계: 학생 명렬표 검증 및 저장 (텍스트 / 엑셀·한글 드래그·첨부)
// ==========================================================================
function renderStudents(students) {
  const box = document.getElementById("studentPreview");
  box.textContent = "";
  if (!students || students.length === 0) {
    box.textContent = "등록된 학생 명렬표가 없습니다.";
    return;
  }
  const strong = document.createElement("strong");
  strong.textContent = `총 ${students.length}명 등록됨: `;
  box.appendChild(strong);
  box.appendChild(document.createTextNode(students.map(s => `${s.no}번 ${s.name}`).join(", ")));
}

function confirmAndSaveStudents(parsedStudents) {
  if (!parsedStudents || parsedStudents.length === 0) {
    return alert("유효한 학생 명렬표를 찾지 못했습니다.");
  }

  const seenNos = new Set();
  for (let i = 0; i < parsedStudents.length; i++) {
    const no = Number(parsedStudents[i].no);
    const name = String(parsedStudents[i].name || "").trim();
    if (!Number.isInteger(no) || no <= 0) {
      return alert(`${i + 1}번째 항목의 출석 번호가 올바르지 않아 저장을 거절했습니다.`);
    }
    if (!name) {
      return alert(`${no}번 학생의 성명이 비어 있어 저장을 거절했습니다.`);
    }
    if (seenNos.has(no)) {
      const prevStu = parsedStudents.find(s => Number(s.no) === no);
      const prevName = prevStu ? prevStu.name : "";
      return alert(`중복된 출석 번호(${no}번: '${prevName}' / '${name}')가 있어 저장을 거절했습니다.`);
    }
    seenNos.add(no);
  }

  const existing = loadJson(STORAGE_KEYS.STUDENTS, []);
  const previewNames = parsedStudents.slice(0, 5).map(s => `${s.no}번 ${s.name}`).join(", ");
  const moreText = parsedStudents.length > 5 ? ` 외 ${parsedStudents.length - 5}명` : "";
  let msg = `총 ${parsedStudents.length}명(${previewNames}${moreText})의 명렬표를 인식했습니다.\n`;
  if (existing.length > 0) {
    msg += `\n⚠️ 기존 명렬표(${existing.length}명)가 있습니다. 새 명렬표로 교체하시겠습니까?`;
  } else {
    msg += `이 명렬표로 저장하시겠습니까?`;
  }

  if (!confirm(msg)) return;
  saveJson(STORAGE_KEYS.STUDENTS, parsedStudents);
  refreshAllViews();
  showStatus(`학생 ${parsedStudents.length}명의 명렬표가 저장되었습니다.`, 3000);
}

// ==========================================================================
// 한글(.hwp / .hwpx) 파일 텍스트 및 명렬표 추출기
// ==========================================================================
function isOle2Binary(arrayBuffer) {
  const bytes = new Uint8Array(arrayBuffer);
  const oleSig = [0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1];
  if (bytes.length < 512) return false;
  for (let i = 0; i < 8; i++) {
    if (bytes[i] !== oleSig[i]) return false;
  }
  return true;
}

async function extractTextFromHwpBinary(arrayBuffer) {
  const bytes = new Uint8Array(arrayBuffer);
  const view = new DataView(arrayBuffer);

  if (!isOle2Binary(arrayBuffer)) {
    throw new Error("올바른 한글(.hwp) 문서 형식이 아닙니다.");
  }

  const sectorShift = view.getUint16(30, true);
  const sectorSize = 1 << sectorShift;
  const miniSectorShift = view.getUint16(32, true);
  const miniSectorSize = 1 << miniSectorShift;
  const firstDirSector = view.getUint32(48, true);
  const miniCutoff = view.getUint32(56, true);
  const firstMiniFatSector = view.getUint32(60, true);

  function getSector(secId) {
    const offset = (secId + 1) * sectorSize;
    return bytes.subarray(offset, offset + sectorSize);
  }

  const fat = [];
  for (let i = 0; i < 109; i++) {
    const fatSec = view.getUint32(76 + i * 4, true);
    if (fatSec < 0xFFFFFFFC) {
      const sec = getSector(fatSec);
      const secView = new DataView(sec.buffer, sec.byteOffset, sec.byteLength);
      for (let j = 0; j < sectorSize / 4; j++) {
        fat.push(secView.getUint32(j * 4, true));
      }
    }
  }

  function readChain(startSec, maxBytes) {
    const chunks = [];
    let total = 0;
    let cur = startSec;
    const visited = new Set();
    while (cur < 0xFFFFFFFC && !visited.has(cur)) {
      visited.add(cur);
      const sec = getSector(cur);
      chunks.push(sec);
      total += sec.length;
      if (maxBytes && total >= maxBytes) break;
      cur = fat[cur];
    }
    const out = new Uint8Array(maxBytes ? Math.min(total, maxBytes) : total);
    let pos = 0;
    for (const ch of chunks) {
      const copyLen = Math.min(ch.length, out.length - pos);
      out.set(ch.subarray(0, copyLen), pos);
      pos += copyLen;
      if (pos >= out.length) break;
    }
    return out;
  }

  const dirBytes = readChain(firstDirSector);
  const dirView = new DataView(dirBytes.buffer, dirBytes.byteOffset, dirBytes.byteLength);
  const decoderUtf16 = new TextDecoder("utf-16le");
  const entries = [];

  for (let i = 0; i + 128 <= dirBytes.length; i += 128) {
    const nameLen = dirView.getUint16(i + 64, true);
    if (nameLen === 0) continue;
    const name = decoderUtf16.decode(dirBytes.subarray(i, i + nameLen - 2));
    const etype = dirBytes[i + 66];
    const startSec = dirView.getUint32(i + 116, true);
    const streamSize = dirView.getUint32(i + 120, true);
    entries.push({ name, etype, startSec, streamSize });
  }

  const rootEntry = entries[0];
  const miniStream = (rootEntry && rootEntry.startSec < 0xFFFFFFFC)
    ? readChain(rootEntry.startSec, rootEntry.streamSize)
    : new Uint8Array(0);

  const miniFat = [];
  if (firstMiniFatSector < 0xFFFFFFFC) {
    const mfBytes = readChain(firstMiniFatSector);
    const mfView = new DataView(mfBytes.buffer, mfBytes.byteOffset, mfBytes.byteLength);
    for (let j = 0; j < mfBytes.length / 4; j++) {
      miniFat.push(mfView.getUint32(j * 4, true));
    }
  }

  function readMiniChain(startSec, size) {
    const out = new Uint8Array(size);
    let pos = 0;
    let cur = startSec;
    const visited = new Set();
    while (cur < 0xFFFFFFFC && pos < size && !visited.has(cur)) {
      visited.add(cur);
      const off = cur * miniSectorSize;
      const copyLen = Math.min(miniSectorSize, size - pos);
      out.set(miniStream.subarray(off, off + copyLen), pos);
      pos += copyLen;
      cur = miniFat[cur];
    }
    return out;
  }

  const streams = {};
  for (const ent of entries) {
    if (ent.etype === 2) {
      streams[ent.name] = ent.streamSize < miniCutoff
        ? readMiniChain(ent.startSec, ent.streamSize)
        : readChain(ent.startSec, ent.streamSize);
    }
  }

  let isCompressed = true;
  if (streams["FileHeader"] && streams["FileHeader"].length >= 40) {
    const fhView = new DataView(streams["FileHeader"].buffer, streams["FileHeader"].byteOffset, 40);
    const flags = fhView.getUint32(36, true);
    isCompressed = Boolean(flags & 1);
  }

  const sectionNames = Object.keys(streams)
    .filter(n => /^Section\d+$/.test(n))
    .sort((a, b) => Number(a.replace("Section", "")) - Number(b.replace("Section", "")));

  const extractedParagraphs = [];
  for (const secName of sectionNames) {
    try {
      const secBytes = streams[secName];
      const raw = (isCompressed && typeof pako !== "undefined")
        ? pako.inflateRaw(secBytes)
        : secBytes;
      const rView = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
      let idx = 0;
      while (idx + 4 <= raw.length) {
        const hdr = rView.getUint32(idx, true);
        const tagId = hdr & 0x3FF;
        let size = (hdr >> 20) & 0xFFF;
        idx += 4;
        if (size === 0xFFF) {
          if (idx + 4 > raw.length) break;
          size = rView.getUint32(idx, true);
          idx += 4;
        }
        if (idx + size > raw.length) break;
        if (tagId === 67) {
          let line = "";
          let p = idx;
          const end = idx + size;
          while (p + 1 < end) {
            const code = rView.getUint16(p, true);
            if ([1, 2, 3, 4, 5, 6, 7, 8, 9, 11, 12, 14, 15, 16, 17, 18, 21, 22, 23].includes(code)) {
              p += 16;
              continue;
            } else if (code === 10 || code === 13) {
              line += "\n";
            } else if (code >= 32) {
              line += String.fromCharCode(code);
            }
            p += 2;
          }
          const trimmed = line.trim();
          if (trimmed) extractedParagraphs.push(trimmed);
        }
        idx += size;
      }
    } catch (e) {}
  }

  if (extractedParagraphs.length > 0) {
    return extractedParagraphs.join("\n");
  }

  if (streams["PrvText"]) {
    const prv = decoderUtf16.decode(streams["PrvText"]);
    if (prv && prv.trim().length > 0) {
      return prv.replace(/<([^>]*)>/g, " $1 ").replace(/\s+\n/g, "\n");
    }
  }

  throw new Error("한글(.hwp) 파일 내부에서 텍스트를 추출하지 못했습니다.");
}

async function extractTextFromHwpx(arrayBuffer) {
  if (isOle2Binary(arrayBuffer)) {
    return await extractTextFromHwpBinary(arrayBuffer);
  }
  const zip = await JSZip.loadAsync(arrayBuffer);
  let fullText = "";
  const sectionFiles = Object.keys(zip.files)
    .filter(n => n.startsWith("Contents/section") && n.endsWith(".xml"))
    .sort();
  for (const secName of sectionFiles) {
    const xmlStr = await zip.files[secName].async("string");
    const xmlDoc = new DOMParser().parseFromString(xmlStr, "text/xml");
    const nodes = xmlDoc.getElementsByTagName("*");
    for (let i = 0; i < nodes.length; i++) {
      if (nodes[i].localName === "t" && nodes[i].textContent) {
        fullText += nodes[i].textContent + "\n";
      }
    }
    fullText += "\n";
  }
  return fullText;
}

function isLikelyStudentName(str) {
  const s = String(str || "").trim();
  if (!s) return false;
  if (["번호", "이름", "성명", "반/번호", "비고", "확인", "체크"].includes(s)) return false;
  if (/^[0-9\s./:()-]+$/.test(s)) return false;
  if (/\d+\s*(학년|반|번|월|일|명|점)/.test(s)) return false;
  return /^[가-힣a-zA-Z·\s]{2,15}$/.test(s);
}

function parseStudentsFromRawText(rawText) {
  const lines = String(rawText || "")
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(l => l.length > 0);

  const students = [];
  let pendingNo = null;
  let rosterStarted = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    if (line === "번호" || line === "반/번호" || line === "이름" || line === "성명" || line === "번호 이름" || line === "번호 성명") {
      rosterStarted = true;
      continue;
    }

    if (!rosterStarted && students.length === 0 && pendingNo === null) {
      if (/^\d+\s*-\s*\d+/.test(line) || !isLikelyStudentName(line.replace(/^\d+[\s\t.,)-]*/, ""))) {
        continue;
      }
    }

    const matchEmptyNo = line.match(/^(\d+)$/);
    if (matchEmptyNo) {
      const candidateNo = parseInt(matchEmptyNo[1], 10);
      const nextLine = (i + 1 < lines.length) ? lines[i + 1] : "";
      if (pendingNo !== null) {
        if (isLikelyStudentName(line)) {
          students.push({ no: pendingNo, name: line });
          pendingNo = null;
          continue;
        }
        throw new Error(`${pendingNo}번 학생의 성명이 비어 있어 저장을 거절했습니다.`);
      }
      if (candidateNo > 0 && candidateNo <= 100 && isLikelyStudentName(nextLine)) {
        pendingNo = candidateNo;
        rosterStarted = true;
      }
      continue;
    }

    const matchSameLine = line.match(/^(\d+)[\s\t.,)]+(.+)$/);
    if (matchSameLine) {
      const no = parseInt(matchSameLine[1], 10);
      const name = matchSameLine[2].trim();
      if (no > 0 && no <= 100 && isLikelyStudentName(name)) {
        if (pendingNo !== null) {
          throw new Error(`${pendingNo}번 학생의 성명이 비어 있어 저장을 거절했습니다.`);
        }
        rosterStarted = true;
        students.push({ no, name });
      }
      continue;
    }

    if (pendingNo !== null) {
      if (isLikelyStudentName(line)) {
        students.push({ no: pendingNo, name: line });
        pendingNo = null;
      } else {
        throw new Error(`${pendingNo}번 학생의 성명이 비어 있어 저장을 거절했습니다.`);
      }
    }
  }

  if (pendingNo !== null) {
    throw new Error(`${pendingNo}번 학생의 성명이 비어 있어 저장을 거절했습니다.`);
  }
  return students;
}

function handleStudentText() {
  const raw = document.getElementById("studentTextInput").value.trim();
  if (!raw) return alert("학생 명렬표 텍스트를 입력해 주세요.");

  const lines = raw.split(/\r?\n/).map(l => l.trim()).filter(l => l.length > 0);
  const students = [];
  let pendingNo = null;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const matchEmptyName = line.match(/^(\d+)[\s\t.,)-]*$/);
    if (matchEmptyName) {
      if (pendingNo !== null) return alert(`${pendingNo}번 학생의 성명이 비어 있어 저장을 거절했습니다.`);
      pendingNo = parseInt(matchEmptyName[1], 10);
      continue;
    }
    const matchSameLine = line.match(/^(\d+)[\s\t.,)-]+(.+)$/);
    if (matchSameLine) {
      if (pendingNo !== null) return alert(`${pendingNo}번 학생의 성명이 비어 있어 저장을 거절했습니다.`);
      const no = parseInt(matchSameLine[1], 10);
      const name = matchSameLine[2].trim();
      if (name !== "성명" && name !== "이름") students.push({ no, name });
      continue;
    }
    if (pendingNo !== null) {
      const name = line.trim();
      if (name !== "성명" && name !== "이름") students.push({ no: pendingNo, name });
      pendingNo = null;
    } else {
      return alert(`출석 번호 없이 이름만 입력된 줄("${line}")이 있어 저장을 거절했습니다.`);
    }
  }
  if (pendingNo !== null) return alert(`${pendingNo}번 학생의 성명이 비어 있어 저장을 거절했습니다.`);
  confirmAndSaveStudents(students);
}

function handleStudentFileChange(event) {
  const file = event.target.files[0];
  if (file) processStudentFile(file);
  event.target.value = "";
}

async function processStudentFile(fileOrList) {
  const file = Array.isArray(fileOrList) ? fileOrList[0] : fileOrList;
  if (!file) return;
  const ext = file.name.split(".").pop().toLowerCase();
  if (!["xlsx", "xls", "csv", "hwp", "hwpx"].includes(ext)) {
    return alert("학생 명렬표는 엑셀(.xlsx, .xls, .csv) 또는 한글(.hwp, .hwpx) 파일만 지원합니다.");
  }

  try {
    const arrayBuffer = await file.arrayBuffer();

    if (ext === "hwp" || ext === "hwpx") {
      const extractedText = ext === "hwp"
        ? await extractTextFromHwpBinary(arrayBuffer)
        : await extractTextFromHwpx(arrayBuffer);
      const students = parseStudentsFromRawText(extractedText);
      confirmAndSaveStudents(students);
      return;
    }

    const data = new Uint8Array(arrayBuffer);
    const workbook = XLSX.read(data, { type: "array" });
    const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
    const rows = XLSX.utils.sheet_to_json(firstSheet, { header: 1 });
    const students = [];

    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      if (!r || r.length === 0) continue;
      const col0 = String(r[0] !== undefined ? r[0] : "").trim();
      const col1 = String(r[1] !== undefined ? r[1] : "").trim();
      if (!col0 && !col1) continue;
      if (col0 === "번호" || col1 === "성명" || col1 === "이름") continue;
      const no = parseInt(col0.replace(/[^0-9]/g, ""), 10);
      if (isNaN(no) || no <= 0) return alert(`엑셀 ${i + 1}행의 번호가 올바르지 않습니다.`);
      if (!col1) return alert(`엑셀 ${no}번 학생의 성명이 비어 있습니다.`);
      students.push({ no, name: col1 });
    }
    confirmAndSaveStudents(students);
  } catch (err) {
    alert("명렬표 파일 읽기 오류: " + err.message);
  }
}

// ==========================================================================
// 2단계: 평가도구 드래그·첨부 및 분류 · 단원별 생성 · DB 반영 · 문장 직접 수정/교체
// ==========================================================================
function setEvalFileSelection(fileOrList) {
  const file = Array.isArray(fileOrList) ? fileOrList[0] : fileOrList;
  if (!file) return;
  const ext = file.name.split(".").pop().toLowerCase();
  if (!["hwp", "hwpx", "pdf", "txt"].includes(ext)) {
    return alert("평가도구는 .hwp, .hwpx, .pdf, .txt 파일만 지원합니다.");
  }
  selectedEvalFile = file;
  const label = document.getElementById("evalFileLabel");
  label.textContent = `선택된 파일: ${file.name} (${Math.round(file.size / 1024)} KB)`;
  showStatus(`평가도구 파일(${file.name})이 준비되었습니다. 아래 [1단계: 첨부파일에서 과목·단원 분류하기]를 눌러주세요.`, 3000);
}

function handleEvalFileChange(event) {
  const file = event.target.files[0];
  if (file) setEvalFileSelection(file);
}

async function callGeminiJson(parts, temperature) {
  const apiKey = localStorage.getItem(STORAGE_KEYS.API_KEY);
  if (!apiKey) {
    throw new Error("[키·권한 오류] 저장된 API 키가 없습니다. 0단계에서 API 키를 먼저 저장해 주세요.");
  }

  let lastErr = new Error("[API 호출 오류] 가능한 모델에서 응답을 받지 못했습니다.");

  for (const modelName of MODEL_PRIORITY) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelName)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    let res;
    try {
      res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts }],
          generationConfig: {
            responseMimeType: "application/json",
            temperature
          }
        })
      });
    } catch (e) {
      lastErr = new Error("[네트워크 오류] Gemini 서버에 연결하지 못했습니다.");
      continue;
    }

    const rawText = await res.text();
    let resJson = null;
    try {
      resJson = JSON.parse(rawText);
    } catch (e) {
      lastErr = new Error(`[응답 처리 오류] 서버 응답 해석 실패 (HTTP ${res.status})`);
      continue;
    }

    if (!res.ok) {
      const apiMsg = sanitizeErrorMessage(resJson.error ? resJson.error.message : "");
      if (res.status === 400 || res.status === 401 || res.status === 403) {
        throw new Error("[키·권한 오류] API 키가 유효하지 않거나 권한이 없습니다.");
      }
      if (res.status === 429) {
        lastErr = new Error("[호출 한도 초과] 요청 한도를 초과했습니다. 잠시 후 실패한 단원만 재시도해 주세요.");
        continue;
      }
      if (res.status === 404 || /model|not found|supported/i.test(apiMsg)) {
        lastErr = new Error(`[모델 오류] 지정된 모델(${modelName})을 사용할 수 없습니다.`);
        continue;
      }
      lastErr = new Error(`[API 호출 오류] HTTP ${res.status}`);
      continue;
    }

    try {
      const aiText = resJson.candidates[0].content.parts[0].text;
      return JSON.parse(aiText);
    } catch (e) {
      lastErr = new Error("[응답 처리 오류] AI가 올바른 JSON 형식을 반환하지 않았습니다. 해당 단원을 재시도해 주세요.");
    }
  }

  throw lastErr;
}

async function runClassification(payload) {
  if (currentJobId) {
    return alert(`현재 탭에 미반영 작업(${currentJobId})이 있습니다. 먼저 완료 과목을 반영하거나 [임시 결과 비우기]를 실행해 주세요.`);
  }
  const existingActive = loadJson(STORAGE_KEYS.ACTIVE_JOB, null);
  if (existingActive && existingActive.jobId && existingActive.manifest && existingActive.manifest.length > 0) {
    return alert(`저장된 미반영 작업(${existingActive.jobId})이 있습니다. 상단 [기존 작업 이어받기] 또는 [임시 작업 비우기]를 먼저 처리해 주세요.`);
  }

  setAllActionLocks(true);
  showStatus("1단계: 평가도구에서 과목명과 단원을 분류하고 있습니다...");

  try {
    const prompt = `
당신은 초등학교 평가계획서 문서를 구조화하는 전문가입니다.
제공된 전과목 평가도구 원문을 분석하여, 각 평가 항목이 속한 [과목명]과 [단원명], 그리고 해당 단원의 [평가도구 원문 전체 내용]을 빠짐없이 분리해 JSON으로 반환하세요.

[분류 규칙]
1. 과목명은 시트 이름으로 쓰기 좋게 깔끔하게 정제한다. (예: "<국어과 교사별 평가>" -> "국어", "<학교 자율시간 디지털과 진로Ⅱ 교사별 평가>" -> "디지털과 진로Ⅱ")
2. 같은 과목 내에 단원명이 중복되는 경우, 평가요소나 영역을 괄호로 덧붙여 구분한다.
3. rawContent에는 해당 단원의 성취기준, 평가요소, 평가과제, 성취수준별 채점기준 원문을 누락 없이 담는다.
4. 학생 개인정보는 절대 포함하지 않는다.

반드시 아래 JSON 형식으로만 응답하세요:
{
  "items": [
    { "subjectName": "국어", "unitName": "1. 비교하며 읽어요", "rawContent": "..." }
  ]
}`;

    const parts = [{ text: prompt }];
    if (payload.extractedText && payload.extractedText.trim().length > 20) {
      parts.push({ text: "\n[전과목 평가도구 원문]\n" + payload.extractedText });
    } else if (payload.base64Data) {
      parts.push({ inlineData: { mimeType: payload.mimeType || "application/pdf", data: payload.base64Data } });
    } else {
      throw new Error("입력된 평가도구 내용이 너무 짧거나 읽을 수 없습니다.");
    }

    const parsed = await callGeminiJson(parts, 0.2);
    if (!parsed.items || !Array.isArray(parsed.items) || parsed.items.length === 0) {
      throw new Error("원문에서 과목과 단원을 추출하지 못했습니다.");
    }

    classifiedItems = parsed.items.map((it, idx) => ({
      id: "item_" + idx + "_" + Date.now(),
      subjectName: String(it.subjectName || "").trim(),
      unitName: String(it.unitName || "").trim(),
      rawContent: String(it.rawContent || "").trim(),
      checked: true,
      status: "pending",
      statusMsg: "대기 중"
    }));

    renderClassificationReview();
    showStatus("분류 완료! 과목명·단원명을 확인한 뒤 '평어 생성 시작'을 눌러주세요.", 4000);
  } catch (err) {
    hideStatus();
    alert(err.message);
  } finally {
    setAllActionLocks(false);
  }
}

function handleClassifyText() {
  const text = document.getElementById("evalTextInput").value.trim();
  if (text.length < 30) return alert("평가도구 원문 텍스트를 붙여넣어 주세요.");
  runClassification({ extractedText: text });
}

async function handleClassifyFile() {
  const file = selectedEvalFile || document.getElementById("evalFile").files[0];
  if (!file) return alert("평가도구 파일(.hwp, .hwpx, .pdf, .txt)을 드래그하거나 선택해 주세요.");

  try {
    const ext = file.name.split(".").pop().toLowerCase();
    const arrayBuffer = await file.arrayBuffer();
    const payload = { mimeType: file.type };

    if (ext === "hwp" || isOle2Binary(arrayBuffer)) {
      payload.extractedText = await extractTextFromHwpBinary(arrayBuffer);
    } else if (ext === "hwpx") {
      payload.extractedText = await extractTextFromHwpx(arrayBuffer);
    } else if (ext === "txt") {
      payload.extractedText = await file.text();
    } else if (ext === "pdf") {
      payload.mimeType = "application/pdf";
      payload.base64Data = await new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(r.result.split(",")[1]);
        r.onerror = reject;
        r.readAsDataURL(file);
      });
    } else {
      return alert("지원하지 않는 파일 형식입니다. .hwp, .hwpx, .pdf, .txt 파일을 이용해 주세요.");
    }
    await runClassification(payload);
  } catch (e) {
    alert("파일 처리 중 오류: " + e.message);
  }
}

function renderClassificationReview() {
  const box = document.getElementById("reviewBox");
  const chipsDiv = document.getElementById("classifySummaryChips");
  const dupBox = document.getElementById("duplicateWarningBox");
  const listDiv = document.getElementById("classifiedUnitsList");

  if (!classifiedItems || classifiedItems.length === 0) {
    box.style.display = "none";
    return;
  }

  box.style.display = "block";
  chipsDiv.textContent = "";
  listDiv.textContent = "";

  const subCounts = {};
  const pairCounts = {};
  const duplicates = [];
  let hasRetryable = false;

  classifiedItems.forEach(it => {
    if (it.status === "fail" || it.status === "pending") hasRetryable = true;
    if (!it.checked) return;
    const s = it.subjectName.trim();
    const u = it.unitName.trim();
    subCounts[s] = (subCounts[s] || 0) + 1;
    const pairKey = s + "::" + u;
    pairCounts[pairKey] = (pairCounts[pairKey] || 0) + 1;
    if (pairCounts[pairKey] === 2) duplicates.push(`[${s}] ${u}`);
  });

  Object.keys(subCounts).forEach(sub => {
    const chip = document.createElement("span");
    chip.className = "chip";
    chip.textContent = `${sub}: ${subCounts[sub]}개 단원`;
    chipsDiv.appendChild(chip);
  });

  if (duplicates.length > 0) {
    dupBox.style.display = "block";
    dupBox.textContent = "⚠️ 동일 과목 내 중복된 단원명이 있습니다. 생성 전에 이름을 구분해 수정해 주세요: " + duplicates.join(", ");
  } else {
    dupBox.style.display = "none";
  }

  const startBtn = document.getElementById("startGenBtn");
  const retryBtn = document.getElementById("retryFailedBtn");
  if (currentJobId) {
    startBtn.style.display = "none";
    retryBtn.style.display = hasRetryable ? "inline-block" : "none";
  } else {
    startBtn.style.display = "inline-block";
    retryBtn.style.display = "none";
  }

  classifiedItems.forEach((it, idx) => {
    const row = document.createElement("div");
    row.className = "unit-edit-row";

    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.checked = it.checked;
    cb.disabled = isGenerating || Boolean(currentJobId);
    cb.style.width = "18px";
    cb.style.height = "18px";
    cb.onchange = () => { classifiedItems[idx].checked = cb.checked; renderClassificationReview(); };

    const subInput = document.createElement("input");
    subInput.type = "text";
    subInput.value = it.subjectName;
    subInput.placeholder = "과목명";
    subInput.disabled = isGenerating || Boolean(currentJobId);
    subInput.style.flex = "0 0 140px";
    subInput.onchange = () => { classifiedItems[idx].subjectName = subInput.value.trim(); renderClassificationReview(); };

    const unitInput = document.createElement("input");
    unitInput.type = "text";
    unitInput.value = it.unitName;
    unitInput.placeholder = "단원명";
    unitInput.disabled = isGenerating || Boolean(currentJobId);
    unitInput.style.flex = "1 1 240px";
    unitInput.onchange = () => { classifiedItems[idx].unitName = unitInput.value.trim(); renderClassificationReview(); };

    const pill = document.createElement("span");
    pill.className = "unit-status-pill" +
      (it.status === "ok" ? " ok" : it.status === "fail" ? " fail" : it.status === "running" ? " running" : "");
    pill.textContent = it.statusMsg;

    row.appendChild(cb);
    row.appendChild(subInput);
    row.appendChild(unitInput);
    row.appendChild(pill);
    listDiv.appendChild(row);
  });
}

function stripMiddleDots(text) {
  return String(text || "")
    .replace(/\s*[·ㆍ・•‧∙]\s*/g, ", ")
    .replace(/,\s*,+/g, ", ")
    .replace(/\s+/g, " ")
    .trim();
}

function cleanAndDeduplicateSentences(arr) {
  if (!Array.isArray(arr)) return [];
  const seen = new Set();
  const result = [];
  arr.forEach(raw => {
    let s = stripMiddleDots(String(raw || "").replace(/["']/g, ""));
    if (!s) return;
    const firstEndMatch = s.match(/^(.+?(?:함|임))\.(?:\s+.+)?$/);
    if (firstEndMatch) {
      s = firstEndMatch[1] + ".";
    }
    if (/^.+?(?:함|임)\.\s+/.test(s)) return;
    for (const fw of FORBIDDEN_WORDS) {
      if (s.indexOf(fw) !== -1) return;
    }
    if (!s.endsWith("함.") && !s.endsWith("임.") && !s.endsWith("함") && !s.endsWith("임")) return;
    if (s.endsWith("함") || s.endsWith("임")) s += ".";
    const norm = s.replace(/\s+/g, " ");
    if (!seen.has(norm)) {
      seen.add(norm);
      result.push(norm);
    }
  });
  return result;
}

async function generateUnitPhrases(subjectName, unitName, rawContent) {
  if (rawContent.length < 10) {
    throw new Error(`[${subjectName} - ${unitName}] 평가도구 원문 내용이 부족합니다.`);
  }

  const initialPrompt = `
당신은 초등학교 교사의 생활기록부 교과평어 작성을 돕는 교육과정 전문가입니다.
제공된 [${subjectName} - ${unitName}] 단원의 평가도구 원문을 분석하여 성취수준별 평어 문장 데이터베이스(JSON)를 생성하세요.

[절대 규칙]
1. 4개 등급("1": 매우잘함, "2": 잘함, "3": 보통, "4": 노력요함)의 문장 배열을 생성한다.
2. 문장 개수는 무조건 "1": 25문장, "2": 15문장, "3": 5문장, "4": 5문장으로 서로 겹치지 않게 작성한다.
3. 배열의 각 원소는 반드시 마침표가 1개만 있는 '단일 문장(1문장)'으로 80~120자 내외로 작성한다. (한 항목에 2문장 이상 이어 쓰기 절대 금지)
4. 문장 내부에 큰따옴표("), 작은따옴표('), 가운뎃점(·, ㆍ, • 등)을 절대 넣지 않는다. 단어를 나열할 때는 가운뎃점 대신 쉼표(,)나 '와/과', '및'을 사용한다.
5. '완벽', '동학년 대비', '탁월', '영재성', '단연', '최고', '전문가 수준', '무척', '실수없이', '실수 없이' 등 과한 미사여구를 절대 쓰지 않고 담백하게 기술한다.
6. 모든 문장은 반드시 '~함.' 또는 '~임.'으로 끝맺는다.
7. 초등학교 교육과정 수준의 자연스러운 어휘만 사용한다.

반드시 아래 JSON 형식으로만 응답하세요:
{
  "phrases": {
    "1": ["문장1...", "문장2... (서로 다른 25개)"],
    "2": ["문장1...", "문장2... (서로 다른 15개)"],
    "3": ["문장1...", "문장2... (서로 다른 5개)"],
    "4": ["문장1...", "문장2... (서로 다른 5개)"]
  }
}

[단원 평가도구 원문]
${rawContent}`;

  const parsed1 = await callGeminiJson([{ text: initialPrompt }], 0.75);
  const collected = { "1": [], "2": [], "3": [], "4": [] };

  ["1", "2", "3", "4"].forEach(g => {
    const rawArr = (parsed1.phrases && parsed1.phrases[g]) ? parsed1.phrases[g] : [];
    collected[g] = cleanAndDeduplicateSentences(rawArr).slice(0, TARGET_COUNTS[g]);
  });

  for (let retry = 0; retry < 2; retry++) {
    const deficits = {};
    let hasDeficit = false;
    ["1", "2", "3", "4"].forEach(g => {
      const need = TARGET_COUNTS[g] - collected[g].length;
      if (need > 0) { deficits[g] = need; hasDeficit = true; }
    });
    if (!hasDeficit) break;

    const existingSummary = ["1", "2", "3", "4"]
      .filter(g => deficits[g] > 0)
      .map(g => `${GRADE_LABELS[g]} 기존 문장(중복 금지): ${collected[g].join(" / ")}`)
      .join("\n");
    const needDesc = Object.keys(deficits).map(g => `"${GRADE_LABELS[g]}"(${g}): ${deficits[g] + 2}문장 추가`).join(", ");

    const topUpPrompt = `
[${subjectName} - ${unitName}] 단원의 평가도구 원문을 바탕으로 부족한 등급의 평어 문장만 추가로 생성하세요.
필요한 문장 수: ${needDesc}
1. 아래 이미 생성된 문장과 의미나 표현이 겹치지 않는 새로운 독립 장문(80~120자)으로 작성한다.
2. 큰따옴표("), 작은따옴표('), 가운뎃점(·) 및 과한 미사여구를 절대 사용하지 않는다. (나열 시 쉼표나 조사 사용)
3. 모든 문장은 '~함.' 또는 '~임.'으로 끝맺는다.
${existingSummary}
반드시 JSON으로만 응답: {"phrases":{"1":[],"2":[],"3":[],"4":[]}}
[단원 평가도구 원문]
${rawContent}`;

    const parsedExtra = await callGeminiJson([{ text: topUpPrompt }], 0.8);
    ["1", "2", "3", "4"].forEach(g => {
      if (deficits[g] > 0 && parsedExtra.phrases && Array.isArray(parsedExtra.phrases[g])) {
        collected[g] = cleanAndDeduplicateSentences(collected[g].concat(parsedExtra.phrases[g])).slice(0, TARGET_COUNTS[g]);
      }
    });
  }

  const shortages = [];
  ["1", "2", "3", "4"].forEach(g => {
    if (collected[g].length < TARGET_COUNTS[g]) {
      shortages.push({
        subjectName, unitName, grade: g,
        current: collected[g].length,
        target: TARGET_COUNTS[g],
        missing: TARGET_COUNTS[g] - collected[g].length
      });
    }
  });

  return { collected, shortages };
}

async function handleStartGeneration(onlyRetryable) {
  const checkedAll = classifiedItems.filter(it => it.checked);
  if (checkedAll.length === 0) return alert("생성할 단원을 하나 이상 선택해 주세요.");

  const targets = onlyRetryable
    ? checkedAll.filter(it => it.status === "fail" || it.status === "pending")
    : checkedAll;
  if (targets.length === 0) return alert("재시도할 실패·미생성 단원이 없습니다.");

  const pairSet = new Set();
  for (const it of checkedAll) {
    if (!it.subjectName.trim() || !it.unitName.trim()) return alert("과목명 또는 단원명이 비어 있습니다.");
    const key = it.subjectName.trim() + "::" + it.unitName.trim();
    if (pairSet.has(key)) return alert(`중복된 과목·단원명이 있습니다: [${it.subjectName} - ${it.unitName}]`);
    pairSet.add(key);
  }

  isGenerating = true;
  setAllActionLocks(true);
  renderClassificationReview();

  const progBox = document.getElementById("progressBox");
  const progText = document.getElementById("progressText");
  const progFill = document.getElementById("progressBarFill");
  progBox.style.display = "block";
  progFill.style.width = "4%";

  if (!onlyRetryable) {
    currentJobId = "JOB_" + Date.now() + "_" + Math.floor(Math.random() * 10000);
    const newJob = {
      jobId: currentJobId,
      createdAt: new Date().toISOString(),
      manifest: checkedAll.map(it => ({
        subjectName: it.subjectName.trim(),
        unitName: it.unitName.trim(),
        rawContent: it.rawContent
      })),
      results: {}
    };
    saveJson(STORAGE_KEYS.ACTIVE_JOB, newJob);
  }

  const allShortages = [];
  let failCount = 0;

  for (let i = 0; i < targets.length; i++) {
    const item = targets[i];
    item.status = "running";
    item.statusMsg = "생성 중...";
    renderClassificationReview();

    progFill.style.width = Math.round(((i + 0.3) / targets.length) * 100) + "%";
    progText.textContent = `[작업 ${currentJobId}] (${i + 1}/${targets.length}) [${item.subjectName} - ${item.unitName}] 생성 및 검증 중...`;

    try {
      let collected = null;
      let shortages = [];
      const maxUnitAttempts = 2;

      for (let attempt = 1; attempt <= maxUnitAttempts; attempt++) {
        if (attempt > 1) {
          item.status = "running";
          item.statusMsg = `자동 재시도 (${attempt}/${maxUnitAttempts})...`;
          renderClassificationReview();
          progText.textContent = `[작업 ${currentJobId}] (${i + 1}/${targets.length}) [${item.subjectName} - ${item.unitName}] 문장 수 보충을 위해 자동 재시도 중 (${attempt}/${maxUnitAttempts}회차)...`;
          await new Promise(resolve => setTimeout(resolve, 1200));
        }

        const genRes = await generateUnitPhrases(item.subjectName, item.unitName, item.rawContent);
        collected = genRes.collected;
        shortages = genRes.shortages;

        if (shortages.length === 0) break;
      }

      const latestJob = loadJson(STORAGE_KEYS.ACTIVE_JOB, null);
      if (!latestJob || latestJob.jobId !== currentJobId) {
        throw new Error("작업 상태가 변경되어 임시 저장을 중단했습니다.");
      }
      latestJob.results[item.subjectName + "::" + item.unitName] = collected;
      saveJson(STORAGE_KEYS.ACTIVE_JOB, latestJob);

      if (shortages.length > 0) {
        item.status = "fail";
        item.statusMsg = `부족 (${collected["1"].length}/${collected["2"].length}/${collected["3"].length}/${collected["4"].length})`;
        failCount++;
        shortages.forEach(sh => allShortages.push(sh));
      } else {
        item.status = "ok";
        item.statusMsg = `완료 (${collected["1"].length}/${collected["2"].length}/${collected["3"].length}/${collected["4"].length})`;
      }
    } catch (err) {
      item.status = "fail";
      item.statusMsg = "실패: " + err.message;
      failCount++;
    }

    renderClassificationReview();
    const curJobObj = loadJson(STORAGE_KEYS.ACTIVE_JOB, null);
    if (curJobObj && curJobObj.jobId === currentJobId) {
      renderStagingJob(evaluateActiveJob(curJobObj));
    }
  }

  progFill.style.width = "100%";
  isGenerating = false;
  setAllActionLocks(false);
  renderClassificationReview();

  if (failCount > 0) {
    let msg = `총 ${targets.length}개 중 ${failCount}개 단원에서 오류 또는 문장 수 부족이 발생했습니다.\n완료된 과목만 먼저 반영한 뒤, 남은 과목은 [실패·미생성 단원만 재시도]로 이어서 완료할 수 있습니다.`;
    if (allShortages.length > 0) {
      msg += "\n\n[부족 상세]\n" + allShortages.map(s => `- ${s.subjectName} > ${s.unitName} > ${GRADE_LABELS[s.grade]}: ${s.missing}개 부족 (${s.current}/${s.target})`).join("\n");
    }
    progText.textContent = `일부 단원 미완료 (${failCount}개 단원 확인 필요). 완료된 과목부터 먼저 반영하거나 재시도해 주세요.`;
    alert(msg);
  } else {
    progText.textContent = "선택한 단원의 생성 및 검증이 완료되었습니다! 아래 3단계에서 반영할 과목을 선택한 뒤 반영해 주세요.";
    showStatus("단원 생성 완료! 3단계에서 과목을 선택 후 DB에 반영하세요.", 4500);
  }
}

function evaluateActiveJob(jobObj) {
  if (!jobObj || !Array.isArray(jobObj.manifest)) return null;
  const subjectOrder = [];
  const subjectUnitsMap = {};
  jobObj.manifest.forEach(m => {
    if (!subjectUnitsMap[m.subjectName]) {
      subjectUnitsMap[m.subjectName] = [];
      subjectOrder.push(m.subjectName);
    }
    subjectUnitsMap[m.subjectName].push(m.unitName);
  });

  const subjects = subjectOrder.map(sub => {
    const expectedUnits = subjectUnitsMap[sub];
    let allOk = expectedUnits.length > 0;
    const units = expectedUnits.map(uName => {
      const p = (jobObj.results || {})[sub + "::" + uName];
      if (!p) {
        allOk = false;
        return { unitName: uName, status: "missing", counts: { "1": 0, "2": 0, "3": 0, "4": 0 } };
      }
      const c = {
        "1": (p["1"] || []).length,
        "2": (p["2"] || []).length,
        "3": (p["3"] || []).length,
        "4": (p["4"] || []).length
      };
      const ok = (c["1"] === 25 && c["2"] === 15 && c["3"] === 5 && c["4"] === 5);
      if (!ok) allOk = false;
      return { unitName: uName, status: ok ? "ok" : "incomplete", counts: c };
    });
    return { name: sub, isComplete: allOk, expectedCount: expectedUnits.length, units };
  });

  return { jobId: jobObj.jobId, subjects };
}

function handleToggleSelectAllStaging(isChecked) {
  document.querySelectorAll(".staging-sub-check").forEach(cb => {
    if (cb.dataset.complete === "true" && !cb.disabled) {
      cb.checked = isChecked;
    }
  });
}

function syncSelectAllCheckboxState() {
  const selectAllCb = document.getElementById("selectAllStagingCheck");
  if (!selectAllCb) return;
  const validCbs = Array.from(document.querySelectorAll(".staging-sub-check")).filter(cb => cb.dataset.complete === "true");
  if (validCbs.length === 0) {
    selectAllCb.checked = false;
    selectAllCb.disabled = true;
  } else {
    selectAllCb.disabled = isGenerating;
    selectAllCb.checked = validCbs.every(cb => cb.checked);
  }
}

function renderStagingJob(evaluated) {
  const box = document.getElementById("stagingBox");
  const list = document.getElementById("stagingSubjectList");
  const selectAllLabel = document.getElementById("selectAllSubjectsLabel");
  const selectAllCb = document.getElementById("selectAllStagingCheck");
  list.textContent = "";

  if (!evaluated || !evaluated.subjects || evaluated.subjects.length === 0) {
    box.style.display = "none";
    selectAllLabel.style.display = "none";
    return;
  }

  box.style.display = "block";
  const hasAnyComplete = evaluated.subjects.some(s => s.isComplete);
  selectAllLabel.style.display = hasAnyComplete ? "inline-flex" : "none";
  selectAllCb.checked = false;
  selectAllCb.disabled = isGenerating || !hasAnyComplete;

  const jobInfo = document.createElement("div");
  jobInfo.className = "help";
  jobInfo.style.marginBottom = "8px";
  jobInfo.style.fontWeight = "700";
  jobInfo.textContent = `현재 검증 작업 ID: ${evaluated.jobId}`;
  list.appendChild(jobInfo);

  evaluated.subjects.forEach(sub => {
    const row = document.createElement("div");
    row.className = "subject-item";

    const left = document.createElement("div");
    left.style.display = "flex";
    left.style.alignItems = "flex-start";
    left.style.gap = "10px";

    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.className = "staging-sub-check";
    cb.value = sub.name;
    cb.dataset.complete = sub.isComplete ? "true" : "false";
    cb.checked = false;
    cb.disabled = isGenerating || !sub.isComplete;
    cb.style.marginTop = "4px";
    cb.style.width = "18px";
    cb.style.height = "18px";
    cb.onchange = syncSelectAllCheckboxState;

    const textWrap = document.createElement("div");
    const title = document.createElement("strong");
    title.textContent = sub.isComplete
      ? `[${sub.name}] ✅ 반영 가능 (${sub.expectedCount}개 단원 전체 완료)`
      : `[${sub.name}] ⛔ 반영 불가 (일부 단원 실패·누락 또는 문장 부족)`;

    const desc = document.createElement("div");
    desc.className = "help";
    desc.textContent = sub.units.map(u =>
      u.status === "missing" ? `${u.unitName} (미생성/실패)` : `${u.unitName} (${u.counts["1"]}/${u.counts["2"]}/${u.counts["3"]}/${u.counts["4"]})`
    ).join(" | ");

    textWrap.appendChild(title);
    textWrap.appendChild(desc);
    left.appendChild(cb);
    left.appendChild(textWrap);
    row.appendChild(left);
    list.appendChild(row);
  });
}

function handleCommitToMainDB() {
  if (isGenerating) return;
  const checks = Array.from(document.querySelectorAll(".staging-sub-check:checked"));
  const selectedSubjects = checks.map(c => c.value);
  if (selectedSubjects.length === 0) return alert("DB에 반영할 과목의 체크박스를 먼저 선택해 주세요.");

  const activeJob = loadJson(STORAGE_KEYS.ACTIVE_JOB, null);
  if (!activeJob || activeJob.jobId !== currentJobId) {
    return alert("유효한 활성 작업 ID가 없습니다.");
  }

  const evalInfo = evaluateActiveJob(activeJob);
  const evalMap = {};
  evalInfo.subjects.forEach(s => { evalMap[s.name] = s; });

  for (const sub of selectedSubjects) {
    if (!evalMap[sub] || !evalMap[sub].isComplete) {
      return alert(`[${sub}] 과목의 모든 단원이 25/15/5/5 기준을 충족하지 않아 반영이 차단되었습니다.`);
    }
  }

  if (!confirm(`선택한 [${selectedSubjects.join(", ")}] 과목을 운영 DB에 반영하시겠습니까?\n(선택한 단원만 교체되며 같은 과목의 미선택 단원과 다른 과목 DB는 그대로 보존됩니다.)`)) {
    return;
  }

  const mainDb = loadJson(STORAGE_KEYS.MAIN_DB, {});
  const targetSet = new Set(selectedSubjects);

  selectedSubjects.forEach(sub => {
    if (!mainDb[sub]) mainDb[sub] = [];
    const expectedUnits = evalMap[sub].units.map(u => u.unitName);

    expectedUnits.forEach(uName => {
      const newPhrases = activeJob.results[sub + "::" + uName];
      const existingIdx = mainDb[sub].findIndex(item => item.unitName === uName);
      if (existingIdx !== -1) {
        mainDb[sub][existingIdx].phrases = newPhrases;
      } else {
        mainDb[sub].push({ unitName: uName, phrases: newPhrases });
      }
      delete activeJob.results[sub + "::" + uName];
    });
  });

  activeJob.manifest = activeJob.manifest.filter(m => !targetSet.has(m.subjectName));
  classifiedItems = classifiedItems.filter(it => !targetSet.has(it.subjectName));

  saveJson(STORAGE_KEYS.MAIN_DB, mainDb);
  if (activeJob.manifest.length === 0) {
    localStorage.removeItem(STORAGE_KEYS.ACTIVE_JOB);
    currentJobId = "";
  } else {
    saveJson(STORAGE_KEYS.ACTIVE_JOB, activeJob);
  }

  renderClassificationReview();
  refreshAllViews();
  showStatus(`[${selectedSubjects.join(", ")}] 과목이 운영 DB에 안전하게 반영되었습니다!`, 4000);
}

function handleResumeExistingJob() {
  const activeJob = loadJson(STORAGE_KEYS.ACTIVE_JOB, null);
  if (!activeJob || !activeJob.jobId) return alert("이어받을 활성 작업이 없습니다.");

  currentJobId = activeJob.jobId;
  const evalInfo = evaluateActiveJob(activeJob);
  const statusMap = {};
  evalInfo.subjects.forEach(s => s.units.forEach(u => { statusMap[s.name + "::" + u.unitName] = u; }));

  classifiedItems = activeJob.manifest.map((m, idx) => {
    const info = statusMap[m.subjectName + "::" + m.unitName];
    let status = "pending";
    let statusMsg = "미생성 (대기 중)";
    if (info && info.status === "ok") {
      status = "ok";
      statusMsg = `완료 (${info.counts["1"]}/${info.counts["2"]}/${info.counts["3"]}/${info.counts["4"]})`;
    } else if (info && info.status === "incomplete") {
      status = "fail";
      statusMsg = `부족 (${info.counts["1"]}/${info.counts["2"]}/${info.counts["3"]}/${info.counts["4"]})`;
    } else if (info && info.status === "missing") {
      status = "fail";
      statusMsg = "미생성/실패 (재시도 필요)";
    }
    return {
      id: "resumed_" + idx + "_" + Date.now(),
      subjectName: m.subjectName,
      unitName: m.unitName,
      rawContent: m.rawContent || "",
      checked: true,
      status,
      statusMsg
    };
  });

  renderClassificationReview();
  refreshAllViews();
  showStatus(`기존 작업(${currentJobId})을 이어받았습니다.`, 3000);
}

function handleDiscardActiveJob() {
  if (!confirm("미반영된 임시 작업을 비우시겠습니까? (이미 반영된 운영 DB에는 영향을 주지 않습니다.)")) return;
  localStorage.removeItem(STORAGE_KEYS.ACTIVE_JOB);
  currentJobId = "";
  classifiedItems = [];
  renderClassificationReview();
  refreshAllViews();
  showStatus("임시 작업이 비워졌습니다.", 2500);
}

function handleDiscardCurrentJob() {
  handleDiscardActiveJob();
}

function renderMainSubjects(mainDb) {
  const list = document.getElementById("subjectList");
  list.textContent = "";
  const subjects = Object.keys(mainDb);
  if (subjects.length === 0) {
    const p = document.createElement("p");
    p.className = "help";
    p.textContent = "아직 반영된 운영 DB 과목이 없습니다.";
    list.appendChild(p);
    return;
  }

  subjects.forEach(sub => {
    const units = mainDb[sub] || [];
    const item = document.createElement("div");
    item.className = "subject-item";

    const infoDiv = document.createElement("div");
    const title = document.createElement("strong");
    title.textContent = `[${sub}] (${units.length}개 단원)`;
    const unitDesc = document.createElement("div");
    unitDesc.className = "help";
    unitDesc.textContent = "단원: " + units.map(u => u.unitName).join(" / ");
    infoDiv.appendChild(title);
    infoDiv.appendChild(unitDesc);

    const btnGroup = document.createElement("div");
    btnGroup.className = "row";

    const editBtn = document.createElement("button");
    editBtn.className = "secondary";
    editBtn.textContent = "문장 보기·편집";
    editBtn.onclick = () => openPhraseModal(sub, 0, "1");

    const delBtn = document.createElement("button");
    delBtn.className = "danger";
    delBtn.textContent = "삭제";
    delBtn.onclick = () => {
      if (!confirm(`[${sub}] 과목의 운영 DB를 삭제하시겠습니까?`)) return;
      const db = loadJson(STORAGE_KEYS.MAIN_DB, {});
      delete db[sub];
      saveJson(STORAGE_KEYS.MAIN_DB, db);
      refreshAllViews();
      showStatus(`[${sub}] 과목이 삭제되었습니다.`, 2500);
    };

    btnGroup.appendChild(editBtn);
    btnGroup.appendChild(delBtn);

    item.appendChild(infoDiv);
    item.appendChild(btnGroup);
    list.appendChild(item);
  });
}

// ==========================================================================
// 단원별 등급 문장(25/15/5/5) 미리보기 · 직접 수정 · 삭제 · 1문장 추가 생성 모달
// ==========================================================================
function ensurePhraseModalElement() {
  if (document.getElementById("phraseModalBackdrop")) return;
  const backdrop = document.createElement("div");
  backdrop.id = "phraseModalBackdrop";
  backdrop.className = "modal-backdrop";
  backdrop.onclick = e => {
    if (e.target.id === "phraseModalBackdrop") closePhraseModal();
  };

  backdrop.innerHTML = `
    <div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="phraseModalTitle">
      <div class="modal-header">
        <h3 id="phraseModalTitle">📝 단원별 등급 문장 미리보기 · 직접 수정</h3>
        <button class="danger" onclick="closePhraseModal()">닫기</button>
      </div>
      <div class="modal-body" id="phraseModalBody"></div>
      <div class="modal-footer">
        <button onclick="closePhraseModal()">완료 및 닫기</button>
      </div>
    </div>
  `;
  document.body.appendChild(backdrop);
}

function openPhraseModal(subjectName, unitIdx = 0, grade = "1") {
  ensurePhraseModalElement();
  phraseEditorState = { subject: subjectName, unitIdx: Number(unitIdx) || 0, grade: String(grade || "1") };
  renderPhraseModalContent();
  document.getElementById("phraseModalBackdrop").classList.add("open");
}

function closePhraseModal() {
  const el = document.getElementById("phraseModalBackdrop");
  if (el) el.classList.remove("open");
}

function renderPhraseModalContent() {
  const body = document.getElementById("phraseModalBody");
  if (!body) return;
  body.textContent = "";

  const mainDb = loadJson(STORAGE_KEYS.MAIN_DB, {});
  const units = mainDb[phraseEditorState.subject] || [];
  if (units.length === 0) {
    body.textContent = "선택된 과목의 단원 문장 데이터가 없습니다.";
    return;
  }

  const safeUnitIdx = Math.min(Math.max(0, phraseEditorState.unitIdx), units.length - 1);
  phraseEditorState.unitIdx = safeUnitIdx;
  const currentUnit = units[safeUnitIdx];
  if (!currentUnit.phrases) currentUnit.phrases = { "1": [], "2": [], "3": [], "4": [] };

  document.getElementById("phraseModalTitle").textContent = `📝 [${phraseEditorState.subject}] 문장 미리보기 · 직접 수정`;

  const topBar = document.createElement("div");
  topBar.className = "row";
  topBar.style.marginBottom = "12px";

  const unitSel = document.createElement("select");
  unitSel.style.maxWidth = "340px";
  units.forEach((u, idx) => {
    const opt = document.createElement("option");
    opt.value = String(idx);
    opt.textContent = `${idx + 1}. ${u.unitName}`;
    unitSel.appendChild(opt);
  });
  unitSel.value = String(safeUnitIdx);
  unitSel.onchange = () => {
    phraseEditorState.unitIdx = Number(unitSel.value);
    renderPhraseModalContent();
  };
  topBar.appendChild(unitSel);

  const addOneBtn = document.createElement("button");
  addOneBtn.type = "button";
  addOneBtn.className = "secondary";
  addOneBtn.textContent = "✨ 이 등급 1문장 새로 뽑기";
  addOneBtn.onclick = () => handleGenerateSinglePoolSentence();
  topBar.appendChild(addOneBtn);

  body.appendChild(topBar);

  const gradeTabs = document.createElement("div");
  gradeTabs.className = "tabs";
  ["1", "2", "3", "4"].forEach(g => {
    const list = currentUnit.phrases[g] || [];
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "tab-btn" + (phraseEditorState.grade === g ? " active" : "");
    btn.textContent = `${GRADE_LABELS[g]} (${list.length}/${TARGET_COUNTS[g]})`;
    btn.onclick = () => {
      phraseEditorState.grade = g;
      renderPhraseModalContent();
    };
    gradeTabs.appendChild(btn);
  });
  body.appendChild(gradeTabs);

  const guideNote = document.createElement("div");
  guideNote.className = "help";
  guideNote.style.marginBottom = "10px";
  guideNote.textContent = "※ 각 문장 칸을 클릭해 글자를 고치면 즉시 자동 저장되며, 명사형 종결·맞춤법·띄어쓰기·가운뎃점 검수 결과도 바로 표시됩니다.";
  body.appendChild(guideNote);

  const gKey = phraseEditorState.grade;
  const arr = currentUnit.phrases[gKey] || [];
  if (arr.length === 0) {
    const p = document.createElement("p");
    p.className = "help";
    p.textContent = "이 등급에 저장된 문장이 없습니다. [이 등급 1문장 새로 뽑기]를 눌러 추가해 보세요.";
    body.appendChild(p);
    return;
  }

  arr.forEach((sentence, sIdx) => {
    const row = document.createElement("div");
    row.className = "unit-edit-row";
    row.style.alignItems = "flex-start";

    const numBadge = document.createElement("span");
    numBadge.className = "unit-status-pill";
    numBadge.style.marginTop = "6px";
    numBadge.textContent = `${sIdx + 1}`;

    const editWrap = document.createElement("div");
    editWrap.style.flex = "1 1 320px";
    editWrap.style.display = "flex";
    editWrap.style.flexDirection = "column";
    editWrap.style.gap = "4px";

    const ta = document.createElement("textarea");
    ta.className = "report-editor";
    ta.rows = 2;
    ta.style.minHeight = "52px";
    ta.value = sentence;

    const meta = document.createElement("div");
    meta.className = "report-meta";

    const savedHint = document.createElement("span");
    savedHint.textContent = "클릭하여 직접 수정 가능";

    const rightBox = document.createElement("div");
    rightBox.style.display = "flex";
    rightBox.style.alignItems = "center";
    rightBox.style.gap = "8px";

    const poolQaWrap = document.createElement("span");
    poolQaWrap.className = "qa-badges";

    const lenSpan = document.createElement("span");
    lenSpan.textContent = `글자 수: ${sentence.length}자`;

    function updatePoolQa(txtVal) {
      if (typeof evaluateReportQuality !== "function") return;
      const qa = evaluateReportQuality(txtVal, []);
      poolQaWrap.textContent = "";
      if (qa.isOk) {
        const okB = document.createElement("span");
        okB.className = "qa-badge ok";
        okB.textContent = "검수 통과";
        poolQaWrap.appendChild(okB);
      } else {
        qa.warnings.forEach(w => {
          const wB = document.createElement("span");
          wB.className = "qa-badge warn";
          wB.textContent = w;
          poolQaWrap.appendChild(wB);
        });
      }
    }

    updatePoolQa(sentence);

    ta.addEventListener("input", () => {
      const updated = ta.value;
      lenSpan.textContent = `글자 수: ${updated.length}자`;
      updatePoolQa(updated);

      const dbNow = loadJson(STORAGE_KEYS.MAIN_DB, {});
      if (dbNow[phraseEditorState.subject] && dbNow[phraseEditorState.subject][safeUnitIdx] && dbNow[phraseEditorState.subject][safeUnitIdx].phrases) {
        dbNow[phraseEditorState.subject][safeUnitIdx].phrases[gKey][sIdx] = updated;
        saveJson(STORAGE_KEYS.MAIN_DB, dbNow);
        savedHint.className = "manual-tag";
        savedHint.textContent = "수정 저장됨";
      }
    });

    rightBox.appendChild(poolQaWrap);
    rightBox.appendChild(lenSpan);
    meta.appendChild(savedHint);
    meta.appendChild(rightBox);
    editWrap.appendChild(ta);
    editWrap.appendChild(meta);

    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "danger mini-btn";
    delBtn.style.marginTop = "6px";
    delBtn.textContent = "삭제";
    delBtn.onclick = () => {
      const dbNow = loadJson(STORAGE_KEYS.MAIN_DB, {});
      const targetList = (((dbNow[phraseEditorState.subject] || [])[safeUnitIdx] || {}).phrases || {})[gKey] || [];
      targetList.splice(sIdx, 1);
      dbNow[phraseEditorState.subject][safeUnitIdx].phrases[gKey] = targetList;
      saveJson(STORAGE_KEYS.MAIN_DB, dbNow);
      renderPhraseModalContent();
      showStatus("문장을 삭제했습니다.", 2000);
    };

    row.appendChild(numBadge);
    row.appendChild(editWrap);
    row.appendChild(delBtn);
    body.appendChild(row);
  });
}

async function handleGenerateSinglePoolSentence() {
  const mainDb = loadJson(STORAGE_KEYS.MAIN_DB, {});
  const sub = phraseEditorState.subject;
  const unitIdx = phraseEditorState.unitIdx;
  const gKey = phraseEditorState.grade;
  const currentUnit = (mainDb[sub] || [])[unitIdx];
  if (!currentUnit) return;

  const existingList = (currentUnit.phrases && currentUnit.phrases[gKey]) ? currentUnit.phrases[gKey] : [];
  showStatus(`[${sub} - ${currentUnit.unitName}] ${GRADE_LABELS[gKey]} 1문장을 생성 중입니다...`);

  try {
    const prompt = `
초등학교 교사의 생활기록부 교과평어 문장 풀에 넣을 새 문장 1개만 작성하세요.
과목: ${sub}, 단원: ${currentUnit.unitName}, 성취수준: ${GRADE_LABELS[gKey]}
[규칙]
1. 마침표가 1개만 있는 단일 문장(80~120자 내외)으로 '~함.' 또는 '~임.'으로 끝맺는다.
2. 따옴표(", '), 가운뎃점(·, ㆍ, • 등)과 과한 미사여구('완벽', '탁월', '최고', '무척' 등)를 절대 쓰지 않는다. (단어 나열 시 쉼표나 조사 사용)
3. 기존 문장과 겹치지 않게 작성한다.
기존 문장: ${existingList.join(" / ")}
반드시 JSON으로만 응답: {"sentence":"문장 1개"}`;

    const res = await callGeminiJson([{ text: prompt }], 0.85);
    const cleaned = cleanAndDeduplicateSentences([res && res.sentence ? res.sentence : ""]);
    if (cleaned.length === 0) {
      throw new Error("조건에 맞는 새 문장을 생성하지 못했습니다. 다시 시도해 주세요.");
    }

    const dbNow = loadJson(STORAGE_KEYS.MAIN_DB, {});
    if (!dbNow[sub][unitIdx].phrases) dbNow[sub][unitIdx].phrases = { "1": [], "2": [], "3": [], "4": [] };
    if (!Array.isArray(dbNow[sub][unitIdx].phrases[gKey])) dbNow[sub][unitIdx].phrases[gKey] = [];
    dbNow[sub][unitIdx].phrases[gKey].push(cleaned[0]);
    saveJson(STORAGE_KEYS.MAIN_DB, dbNow);

    renderPhraseModalContent();
    showStatus(`${GRADE_LABELS[gKey]} 문장 풀에 1문장을 추가했습니다.`, 3000);
  } catch (err) {
    hideStatus();
    alert(err.message);
  }
}
