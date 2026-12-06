// MargSutra review app ("Kilometre Stone"). All findings are loaded once; filtering, sorting and drawing happen here.
// One road band is shared by the overview and the worklist: km stones along the asphalt, each observation drawn as its
// IRC sign class (#mk-Critical … #mk-Advisory in index.html) at its design chainage.
const SEV = ["Critical", "Major", "Minor", "Advisory"];
const SEV_VAR = { Critical: "--crit", Major: "--major", Minor: "--minor", Advisory: "--adv" };
const VERDICT_BTN = { true: "Confirm", false: "Reject", unsure: "Unsure" };
const VERDICT_TXT = { true: "Confirmed", false: "Rejected", unsure: "Unsure" };
const VERDICT_KEY = { true: "T", false: "F", unsure: "U" };
const DOC_SHORT = { schA: "Sch A", schB: "Sch B", schC: "Sch C", schD: "Sch D", tcsS: "TCS", tcsDWG: "TCS dwg", ppDWG: "P&P",
  rfDWG: "Furniture", curveXL: "Curves", kmz: "KMZ", costXL: "Cost", patsc: "PATSC", pavRPT: "Pavement", trafRPT: "Traffic", mainRPT: "Main rpt" };
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const AI_TXT = { likely_true: "likely true", likely_false: "likely false", needs_engineer: "needs engineer" };
const aiTag = (f) => f.ai ? `<span class="ai-tag ${f.ai.opinion}" title="AI second opinion">AI: ${AI_TXT[f.ai.opinion]}</span>` : "";
const km = (m) => (m == null ? "" : `${Math.floor(m / 1000)}+${String(Math.round(m % 1000)).padStart(3, "0")}`);
const mark = (sev, size = 15) => `<svg class="mk" width="${size}" height="${size}" role="img" aria-label="${t(sev)}"><use href="#mk-${sev}"/></svg>`;
const plate = (f) => f.chainage != null
  ? `<span class="plate" title="Design chainage ${km(f.chainage)}">${(f.chainage / 1000).toFixed(1)}</span>`
  : `<span class="plate doc" title="No chainage: ${esc(f.evidence[0] ? docName(f.evidence[0].doc) : "package-level")}">${esc(DOC_SHORT[f.evidence[0]?.doc] || "DPR")}</span>`;
const docName = (d) => docs[d] || d;
function where(e) {  // short location of one piece of evidence
  if (!e) return "";
  if (!e.xlsx) return `${docName(e.doc)} p.${e.page}`;
  if (e.doc === "patsc") return `PATSC slide ${e.page}`;
  if (e.doc === "kmz") return `KMZ ${e.chainage || ""}`;
  return `${docName(e.doc).split(" (")[0]}, ${e.section} row ${e.page}`;
}

// ---------------------------------------------------------------- labels: English / हिंदी
// Hand-checked Hindi for the interface's own words; everything else (findings, clauses, evidence) comes from the
// offline translator below. Values (numbers, chainage, codes, ids, file names) and the MargSutra name stay as they are.
const HI = {
  "Overview": "सारांश", "Findings": "कमियाँ", "Scrutiny findings": "जाँच में मिली कमियाँ", "Coverage": "क्या जाँचा", "Check coverage": "क्या-क्या जाँचा गया",
  "Clause library": "नियम पुस्तिका", "Memo & letter": "नोट और पत्र", "Review memorandum & letter": "जाँच नोट और पत्र", "Revisions": "बदलाव",
  "Documents": "दस्तावेज़", "Audit trail": "काम का रिकॉर्ड", "AI second opinion": "AI की राय", "Ask the DPR": "DPR से पूछें", "Run review": "जाँच चलाएँ",
  "DPR appraisal workbench": "DPR जाँच", "Reviewing officer": "जाँच अधिकारी", "Your name": "आपका नाम",
  "Machine-generated findings · for officer review": "कंप्यूटर ने ढूँढी कमियाँ · अधिकारी देखें",
  "Excel register": "Excel सूची", "Review memorandum": "जाँच नोट", "Print": "प्रिंट",
  "Critical": "गंभीर", "Major": "बड़ी", "Minor": "छोटी", "Advisory": "सुझाव",
  "affects approval, safety or cost": "मंज़ूरी, सुरक्षा या खर्च पर असर", "to resolve before approval": "मंज़ूरी से पहले ठीक करना ज़रूरी",
  "documentation and consistency": "कागज़ों में गड़बड़ी", "for the officer's attention": "अधिकारी ध्यान दें",
  "Confirm": "सही है", "Reject": "गलत है", "Unsure": "पक्का नहीं", "Confirmed": "सही माना", "Rejected": "गलत माना",
  "Approval blocked": "मंज़ूरी रुकी", "No open Critical": "कोई गंभीर कमी बाकी नहीं", "No review yet": "अभी जाँच नहीं हुई",
  "Requirement": "नियम क्या कहता है", "Suggested action": "क्या करें", "decided": "तय", "Undo": "वापस लें",
  "Along the road": "सड़क पर कहाँ", "Observations by severity": "कितनी गंभीर", "Submitted DPR package": "जमा की गई DPR फ़ाइलें",
  "Deficiency density": "हर 100 पेज पर कमियाँ", "Limits applied": "लागू सीमाएँ", "Code editions": "नियम पुस्तक के संस्करण", "click to review that class": "इन्हें देखने के लिए क्लिक करें",
  "All families": "सभी प्रकार", "All documents": "सभी दस्तावेज़", "Any verdict": "सभी फ़ैसले", "Not reviewed": "अभी नहीं देखी",
  "Any AI opinion": "AI की कोई भी राय", "AI: likely true": "AI: शायद सही", "AI: likely false": "AI: शायद गलत",
  "AI: needs engineer": "AI: इंजीनियर देखें", "No AI opinion": "AI की राय नहीं",
  "Search chainage, structure, clause   ( / )": "चेनेज, पुल-पुलिया, नियम खोजें   ( / )",
  "observations": "कमियाँ", "of": "में से", "by chainage": "चेनेज के क्रम में", "clear filters": "छँटाई हटाएँ", "Mark these": "इन सब पर",
  "raised": "कमी मिली", "passed": "ठीक", "unable": "जाँच नहीं हो पाई", "checks": "जाँचें",
  "Inspect the Critical observations": "गंभीर कमियाँ देखें", "Critical observations not rejected": "गंभीर कमियाँ अभी बाकी",
  "Major observations remain": "बड़ी कमियाँ बाकी", "confirmed": "सही माना", "rejected": "गलत माना", "precision": "कितनी सही निकलीं", "documents": "दस्तावेज़",
  "pages": "पेज", "overall": "हर 100 पेज पर (कुल)", "per 100 pages": "हर 100 पेज पर", "design chainage, km · click a mark to open it": "डिज़ाइन चेनेज, किमी · खोलने के लिए निशान पर क्लिक करें", "Dark": "डार्क", "Light": "लाइट",
  "AI doubts": "AI को शक", "AI opinion": "AI की राय", "Ask": "पूछें", "Check replies": "जवाब जाँचें", "Check the consultant's compliance statement": "सलाहकार के जवाब जाँचें", "Close page view": "पेज बंद करें", "Close the guide": "गाइड बंद करें", "Critical findings": "गंभीर कमियाँ", "Document": "दस्तावेज़", "Download review memorandum (Word)": "जाँच नोट डाउनलोड करें (Word)", "Family": "प्रकार", "Findings reviewed by the officer": "अधिकारी ने देखी कमियाँ", "Full register": "पूरी सूची", "Guide to this page": "यह पेज कैसे चलाएँ", "Guide to this page (?)": "यह पेज कैसे चलाएँ (?)", "Help and display": "मदद और दिखावट", "Letter to consultant (Word)": "सलाहकार को पत्र (Word)", "Load sample statement": "नमूना जवाब भरें", "Loading the package…": "फ़ाइलें खुल रही हैं…", "Minor bridges": "छोटे पुल", "Observations": "कमियाँ", "Print this view (Ctrl+P)": "यह पेज प्रिंट करें (Ctrl+P)", "Review memory": "पिछली जाँचों से सीख", "Rewrite summary only": "सिर्फ़ सारांश दोबारा लिखें", "Run AI review (all findings)": "AI से सब कमियाँ जँचवाएँ", "Run pipeline": "जाँच शुरू करें", "Save current findings as baseline": "अभी की कमियाँ तुलना के लिए सहेजें", "Saved with every verdict in the audit trail": "हर फ़ैसले के साथ रिकॉर्ड में सहेजा जाता है", "Search findings": "कमियाँ खोजें", "Select a finding.": "कोई कमी चुनें।", "Severity filter": "गंभीरता से छाँटें", "Tables no rule reads": "जिन तालिकाओं की जाँच का नियम नहीं है", "Verdict": "फ़ैसला", "Views": "पेज", "Worklist": "काम की सूची", "include findings not yet confirmed": "जो अभी सही नहीं मानी, वो भी जोड़ें", "MargSutra overview": "MargSutra सारांश", "FAIL": "कमी मिली", "PASS": "ठीक", "UNABLE TO VALIDATE": "जाँच नहीं हो पाई", "Pass": "ठीक", "Fail": "कमी मिली", "found": "मिला", "missing": "नहीं मिला", "Yes": "हाँ", "No": "नहीं", "Close": "बंद करें", "Next": "आगे", "Back": "पीछे", "Done": "हो गया", "Page": "पेज", "page": "पेज", "Evidence": "सबूत", "Rule": "नियम", "Clause": "नियम खंड", "Chainage": "चेनेज", "Status": "स्थिति", "Outcome": "नतीजा", "Check": "जाँच", "Scope": "क्या देखा", "Reason": "वजह", "Remarks": "टिप्पणी", "Reviewer": "जाँचने वाले", "Time": "समय", "Action": "काम", "Value": "मान", "Limit": "सीमा", "Manual": "नियम पुस्तक", "Edition": "संस्करण", "Title": "शीर्षक", "Severity": "कितना गंभीर", "Open": "बाकी", "Resolved": "ठीक हुई", "New": "नई", "Unchanged": "वैसी ही", "Gone": "हट गई", "Show English": "Show English", "All checks": "सारी जाँचें", "Key found in the .env file in the app folder.": "key ऐप फ़ोल्डर की .env फ़ाइल में मिली।", "Gemini API key": "Gemini API key", "Save key": "key सहेजें", "Remove key": "key हटाएँ", "Paste the key here": "key यहाँ पेस्ट करें", "Checking the key with Google…": "Google से key जाँच रहे हैं…", "Google accepted the key: saved": "Google ने key मान ली: सहेज ली", "Key saved, not checked": "key सहेजी, जाँच नहीं हो पाई", "Gemini key removed": "Gemini key हटाई", "Key saved on this computer.": "key इसी कंप्यूटर पर सहेजी है।", "Key found in the GEMINI_API_KEY environment variable.": "key GEMINI_API_KEY में मिली।", "No key yet: the AI pages and Ask work offline without it.": "अभी key नहीं: AI पेज और पूछें इसके बिना भी चलते हैं।", "Click a marker to see its observations, or a culvert, bridge or underpass to open its analysis.": "कमियाँ देखने के लिए किसी निशान पर, या पुलिया, पुल या अंडरपास की पूरी जाँच खोलने के लिए उस पर क्लिक करें।", "Open analysis": "पूरी जाँच खोलें", "No observation within 60 m": "60 m के अंदर कोई कमी नहीं", "observation": "कमी", "Reading every document for this chainage…": "इस चेनेज के लिए हर दस्तावेज़ पढ़ा जा रहा है…", "schedule records": "शेड्यूल में दर्ज", "documents mention this chainage": "दस्तावेज़ों में यह चेनेज है", "observations on it": "इस पर कमियाँ", "What the schedules say": "शेड्यूल में क्या लिखा है", "No schedule record at this chainage.": "इस चेनेज पर शेड्यूल में कुछ दर्ज नहीं।", "No observation on this structure: the documents agree on it as far as the checks read them.": "इस ढाँचे पर कोई कमी नहीं: जाँच के हिसाब से सब दस्तावेज़ एक ही बात कहते हैं।", "Pages that mention": "जिन पेजों में लिखा है", "No page mentions this chainage.": "किसी पेज में यह चेनेज नहीं है।", "Not mentioned in": "इनमें नहीं लिखा", "cites this structure": "इसी ढाँचे की बात", "Open page": "पेज खोलें", "Back to the analysis": "जाँच पर वापस", "vent": "खुला रास्ता", "skew": "तिरछापन", "A ZIP of the whole package works too.": "पूरे पैकेज की एक ZIP भी चलेगी।", "documents added": "फ़ाइलें जुड़ीं", "files not recognised": "फ़ाइलें पहचानी नहीं गईं", "Not recognised in the ZIP": "ZIP में ये पहचानी नहीं गईं", "Add these one by one with Choose file, if they belong to the package:": "अगर ये DPR की हैं, तो 'फ़ाइल चुनें' से एक-एक करके जोड़ें:", "How far the checks can be trusted": "जाँचों पर कितना भरोसा करें", "Planted errors caught": "जान-बूझकर डाली गई गलतियाँ पकड़ी गईं", "Known errors are put into a copy of the sample DPR's data one at a time; the checks must raise the expected finding.": "नमूना DPR के डेटा की कॉपी में एक-एक करके जानी-पहचानी गलती डाली जाती है; जाँच को वही कमी पकड़नी होती है।", "Harmless changes left alone": "बेकसूर बदलाव पर कोई कमी नहीं", "Row order, the current edition cited, sides swapped, rounding: none may raise a finding.": "पंक्तियों का क्रम, सही संस्करण का हवाला, बाएँ-दाएँ अदला-बदली, गोलाई: इनमें से किसी पर कमी नहीं आनी चाहिए।", "false flags": "गलत कमियाँ", "Extracted numbers found on their PDF row": "निकाले गए अंक PDF की उसी पंक्ति में मिले", "values, looked up automatically": "मान, अपने-आप जाँचे गए", "Precision by your verdicts": "आपके फ़ैसलों से सटीकता", "confirmed": "सही", "rejected": "गलत", "Confirm or reject observations on the Findings page; precision is measured from your verdicts.": "कमियाँ पेज पर कमियों को सही या गलत करें; सटीकता आपके फ़ैसलों से नापी जाती है।", "Every test case": "हर जाँच-केस", "Case": "केस", "Change made": "क्या बदला", "caught": "पकड़ी गई", "missed": "छूट गई", "control": "नियंत्रण", "no false flag": "कोई गलत कमी नहीं", "Measured on the sample DPR (python tests/inject_errors.py). The cases are synthetic: they show the checks work, not how often real DPRs contain each error.": "नमूना DPR पर नापा गया (python tests/inject_errors.py)। ये केस बनाए गए हैं: ये दिखाते हैं कि जाँचें काम करती हैं, यह नहीं कि असली DPR में हर गलती कितनी बार होती है।", "Loading the map images…": "नक्शे की तस्वीरें लोड हो रही हैं…", "The map images could not be loaded (no internet?). The road is shown without them.": "नक्शे की तस्वीरें लोड नहीं हुईं (इंटरनेट नहीं?)। सड़क उनके बिना दिख रही है।", "Road map": "सड़क का नक्शा", "3D corridor": "3D सड़क", "Background": "पीछे का नक्शा", "None (works offline)": "कोई नहीं (बिना इंटरनेट चले)", "Street map (internet)": "सड़कों का नक्शा (इंटरनेट)", "Satellite (internet)": "सैटेलाइट (इंटरनेट)", "Structures": "पुल-पुलिया", "GIS layer (GeoJSON)": "GIS फ़ाइल (GeoJSON)", "Bridge, underpass, culvert or junction": "पुल, अंडरपास, पुलिया या चौराहा", "Alignment": "सड़क का रास्ता", "observations carry a chainage on this road.": "कमियाँ इस सड़क के किसी चेनेज पर हैं।", "Click a marker to see its observations.": "कमियाँ देखने के लिए किसी निशान पर क्लिक करें।", "Observation": "कमी", "within": "के अंदर", "No alignment KMZ": "सड़क की KMZ फ़ाइल नहीं है", "Add the alignment KMZ on the Documents page to see the road and its observations on a map.": "सड़क और उसकी कमियाँ नक्शे पर देखने के लिए फ़ाइलें पेज पर KMZ फ़ाइल जोड़ें।", "Drag to turn, scroll to zoom, right-drag to move. Road shades change where the cross-section (TCS) changes; heights are not to scale.": "घुमाने के लिए खींचें, ज़ूम के लिए स्क्रॉल करें, खिसकाने के लिए राइट-क्लिक से खींचें। जहाँ सड़क की बनावट (TCS) बदलती है वहाँ रंग बदलता है; ऊँचाई नाप से नहीं है।", "The 3D view needs WebGL, which this browser has turned off. The plan shows the same observations.": "3D के लिए WebGL चाहिए, जो इस ब्राउज़र में बंद है। प्लान में यही कमियाँ दिखती हैं।", "Could not load": "लोड नहीं हुआ", "Page text and OCR": "पेज का टेक्स्ट और OCR", "read by OCR": "OCR से पढ़ा गया", "Box culvert": "बॉक्स पुलिया", "Pipe culvert": "पाइप पुलिया", "Minor bridge": "छोटा पुल", "Major bridge": "बड़ा पुल", "Vehicular underpass": "गाड़ियों का अंडरपास", "Light vehicular underpass": "हल्की गाड़ियों का अंडरपास", "Pedestrian underpass": "पैदल अंडरपास", "Junction": "चौराहा", "Flyover": "फ्लाईओवर", "How a review goes": "जाँच कैसे होती है", "Create a project": "प्रोजेक्ट बनाएँ", "One for each DPR: its name and NH number.": "हर DPR का एक: नाम और NH नंबर।", "Add the DPR files": "DPR फ़ाइलें जोड़ें", "Drop all of them at once; each finds its place by its name.": "सब एक साथ छोड़ें; हर फ़ाइल अपने नाम से सही जगह लगती है।", "A few minutes for a full package: the documents are checked against each other and the IRC limits.": "पूरी फ़ाइलों में कुछ मिनट: फ़ाइलें आपस में और IRC की सीमाओं से मिलाई जाती हैं।", "Decide and send": "फ़ैसला करें और भेजें", "Confirm or reject each observation, then download the memorandum.": "हर कमी को सही या गलत करें, फिर जाँच नोट डाउनलोड करें।", "Search": "खोजें", "Choose and open": "चुनें और खोलें", "Rename": "नाम बदलें", "Archive": "संग्रह में रखें", "Archive this project?": "यह प्रोजेक्ट संग्रह में रखें?", "It leaves the list. Nothing is deleted: its files, verdicts and audit trail move to the archive folder and can be brought back.": "यह सूची से हट जाएगा। कुछ भी मिटाया नहीं जाता: इसकी फ़ाइलें, फ़ैसले और रिकॉर्ड संग्रह फ़ोल्डर में चले जाते हैं और वापस लाए जा सकते हैं।", "project": "प्रोजेक्ट", "projects": "प्रोजेक्ट", "No files yet": "अभी कोई फ़ाइल नहीं", "Files changed since the review": "जाँच के बाद फ़ाइलें बदलीं", "files": "फ़ाइलें", "More": "और", "Start your first review": "अपनी पहली जाँच शुरू करें", "Create a project for a DPR and add its files. The sample above shows what a finished review looks like.": "किसी DPR का प्रोजेक्ट बनाएँ और उसकी फ़ाइलें जोड़ें। ऊपर वाला नमूना दिखाता है कि पूरी जाँच कैसी दिखती है।", "Archived": "संग्रह में रखा", "Rename project": "प्रोजेक्ट का नाम बदलें", "Schedules": "अनुसूचियाँ", "Drawings": "नक्शे", "Reports": "रिपोर्ट", "Spreadsheets": "Excel फ़ाइलें", "Other documents": "दूसरी फ़ाइलें", "check needs it": "जाँच को इसकी ज़रूरत", "checks need it": "जाँचों को इसकी ज़रूरत", "Files were added or replaced after this review; the findings are for the earlier files.": "इस जाँच के बाद फ़ाइलें जोड़ी या बदली गईं; ये कमियाँ पुरानी फ़ाइलों की हैं।", "One project for each DPR. Open one to review it, or start a new one.": "हर DPR का एक प्रोजेक्ट। जाँच के लिए कोई खोलें, या नया बनाएँ।", "Search projects": "प्रोजेक्ट खोजें", "Recent projects": "हाल के प्रोजेक्ट", "No project matches the search.": "खोज से कोई प्रोजेक्ट नहीं मिला।", "No projects yet.": "अभी कोई प्रोजेक्ट नहीं।", "The review is running; add documents when it has finished.": "जाँच चल रही है; पूरी होने के बाद फ़ाइलें जोड़ें।", "Files as reviewed": "जाँची गई फ़ाइलें", "Open project": "खोलें", "Schedule A": "अनुसूची A", "Schedule B": "अनुसूची B", "Schedule C": "अनुसूची C", "Schedule D": "अनुसूची D", "site and existing features": "जगह और अभी की सड़क", "development of the project highway": "नई सड़क का काम", "project facilities": "सड़क की सुविधाएँ", "specifications and standards": "मानक और नियम", "TCS schedule": "TCS अनुसूची", "Typical cross-section drawings": "सड़क की बनावट के नक्शे (TCS)", "Plan and profile drawings": "प्लान-प्रोफ़ाइल नक्शे", "Road furniture drawings": "साइन-बोर्ड और सड़क फ़र्नीचर के नक्शे", "Curve report (horizontal and vertical alignment)": "मोड़ और ढलान की सूची", "Alignment KMZ (Google Earth)": "सड़क का रास्ता (KMZ, Google Earth)", "Cost estimate and BOQ": "लागत और BOQ", "PATSC presentation": "PATSC प्रेज़ेंटेशन", "Pavement design report": "पेवमेंट डिज़ाइन रिपोर्ट", "Traffic survey report": "ट्रैफ़िक सर्वे रिपोर्ट", "Main DPR report": "मुख्य DPR रिपोर्ट", "Projects": "प्रोजेक्ट", "All projects": "सारे प्रोजेक्ट", "One project for each DPR. Add its documents, run the review, then open the findings.": "हर DPR का एक प्रोजेक्ट। उसकी फ़ाइलें जोड़ें, जाँच चलाएँ, फिर कमियाँ देखें।", "New project": "नया प्रोजेक्ट", "Project name": "प्रोजेक्ट का नाम", "NH number": "NH नंबर", "A document that names another NH is flagged, so the NH number catches copy-paste from another DPR.": "जिस फ़ाइल में कोई दूसरा NH लिखा हो वह पकड़ी जाती है, इससे दूसरी DPR से कॉपी किया हिस्सा पकड़ में आता है।", "Create project": "प्रोजेक्ट बनाएँ", "Cancel": "रद्द करें", "Review running": "जाँच चल रही है", "Not reviewed yet": "अभी जाँच नहीं हुई", "Documents changed since the review": "जाँच के बाद फ़ाइलें बदलीं", "Open now": "अभी खुला है", "Sample DPR": "नमूना DPR", "Critical open": "गंभीर बाकी", "Decided": "तय", "Open the review": "जाँच खोलें", "Add documents": "फ़ाइलें जोड़ें", "DPR documents": "DPR फ़ाइलें", "added": "जुड़ीं", "The sample DPR's documents are fixed. Create a project to add your own.": "नमूना DPR की फ़ाइलें तय हैं। अपनी फ़ाइलें जोड़ने के लिए नया प्रोजेक्ट बनाएँ।", "Drop the DPR files here": "DPR फ़ाइलें यहाँ छोड़ें", "or click to choose them. Each file is matched to its document by its name; check the match below.": "या चुनने के लिए क्लिक करें। हर फ़ाइल अपने नाम से सही जगह लगती है; नीचे देख लें।", "Not added": "नहीं जोड़ी", "Replace": "बदलें", "Choose file": "फ़ाइल चुनें", "Remove": "हटाएँ", "Checks that need a missing document are reported as unable to validate, never as passed.": "जिस जाँच की फ़ाइल नहीं है, उसे 'जाँच नहीं हो पाई' लिखा जाता है, कभी 'ठीक' नहीं।", "Every document of the package is here.": "सारी फ़ाइलें आ गई हैं।", "Run the review again": "जाँच दोबारा चलाएँ", "Run the review": "जाँच चलाएँ", "The connection to the server was lost": "सर्वर से जुड़ाव टूट गया", "Do not add": "न जोड़ें", "Check the matches": "मिलान देख लें", "replaces the file added before": "पहले वाली फ़ाइल की जगह लेगी", "Add these files": "ये फ़ाइलें जोड़ें", "Two files are matched to the same document": "दो फ़ाइलें एक ही जगह लगी हैं", "Opened": "खोला", "Remove this file from the project?": "यह फ़ाइल प्रोजेक्ट से हटाएँ?", "Project created": "प्रोजेक्ट बन गया", "Running on another project": "दूसरे प्रोजेक्ट पर जाँच चल रही है", "Review finished": "जाँच पूरी हुई", "Enter your name": "अपना नाम लिखें", "Save": "सहेजें", "Name removed": "नाम हटाया गया", "Start with these": "पहले ये देखें", "undecided": "तय होना बाकी", "Every observation is decided.": "सब कमियों पर फ़ैसला हो गया।", "Download the review memorandum": "जाँच नोट डाउनलोड करें", "No confirmed observations yet.": "अभी कोई कमी 'सही है' नहीं की गई।", "Confirm observations on the Findings page, or include the undecided ones.": "कमियाँ पेज पर कमियों को 'सही है' करें, या बिना तय वाली भी जोड़ लें।", "Open the findings": "कमियाँ खोलें", "Include undecided observations": "बिना तय वाली भी जोड़ें", "In this letter": "इस पत्र में", "Nothing yet": "अभी कुछ नहीं", "Before sending": "भेजने से पहले", "Critical still to decide": "गंभीर कमियाँ तय होनी बाकी", "Every Critical decided": "सब गंभीर कमियाँ तय", "Enter your name at the top": "ऊपर अपना नाम लिखें", "Before the consultant resubmits": "सलाहकार के दोबारा जमा करने से पहले", "After the revised DPR is checked": "सुधरी DPR की जाँच के बाद", "Save in step 1 first.": "पहले चरण 1 में सहेजें।", "Saved": "सहेजा गया", "observations still open": "कमियाँ अभी बाकी", "Resolved since the baseline": "तब से ठीक हुईं", "Value changed, problem remains": "मान बदला, कमी बाकी", "New in this run": "इस जाँच में नई", "Baseline saved": "तुलना के लिए सहेज लिया", "Review the DPR package": "DPR फ़ाइलों की जाँच", "Running…": "जाँच चल रही है…", "Intake and fingerprints": "फ़ाइलें लेना और पहचान", "Read schedules": "अनुसूचियाँ पढ़ना", "Build items": "चीज़ों की सूची बनाना", "Link": "आपस में मिलाना", "Run checks": "सारी जाँचें", "Evidence and Excel": "सबूत और Excel", "TCS dwg": "TCS ड्राइंग", "P&P": "प्लान-प्रोफ़ाइल", "Furniture": "फ़र्नीचर", "Curves": "मोड़ सूची", "Pavement": "पेवमेंट", "Traffic": "ट्रैफ़िक", "Main rpt": "मुख्य रिपोर्ट", "Obs. F001 – Complied, radius increased to 260 m ...": "Obs. F001 – ठीक किया, रेडियस बढ़ाकर 260 m किया ...", "Sch A": "अनु. A", "Sch B": "अनु. B", "Sch C": "अनु. C", "Sch D": "अनु. D", "Sch E": "अनु. E", "Cost": "लागत", "Plan": "प्लान", "TCS": "TCS", "PATSC": "PATSC", "arithmetic": "जोड़-घटाव", "completeness": "कुछ छूटा", "count": "गिनती", "confidence high": "भरोसा: ज़्यादा", "confidence medium": "भरोसा: ठीक-ठाक", "confidence low": "भरोसा: कम", "machine-generated · for officer review": "कंप्यूटर ने ढूँढी · अधिकारी देखें", "machine-generated": "कंप्यूटर ने ढूँढी", "Machine-generated": "कंप्यूटर ने ढूँढी", "compliance": "नियम पालन", "consistency": "आपस में मेल", "standards": "मानक", "geometry": "सड़क की बनावट", "structures": "पुल-पुलिया", "cost": "लागत", "quantities": "मात्रा", "documentation": "कागज़ात", "CHAIN INTACT": "रिकॉर्ड सुरक्षित, कोई छेड़छाड़ नहीं", "CHAIN BROKEN": "रिकॉर्ड में छेड़छाड़!", "Who": "कौन", "unknown": "अज्ञात", "excel_exported": "Excel डाउनलोड", "memo_downloaded": "नोट डाउनलोड", "letter_downloaded": "पत्र डाउनलोड", "baseline_saved": "तुलना के लिए सहेजा", "pipeline": "जाँच", "intake": "फ़ाइलें ली गईं", "verdict": "फ़ैसला", "verdict_cleared": "फ़ैसला हटाया", "ai_review_started": "AI जाँच शुरू", "compliance_checked": "जवाब जाँचे", "findings_updated": "कमियाँ अपडेट", "pipeline_started": "जाँच शुरू", "pipeline_finished": "जाँच पूरी", "(not available)": "(उपलब्ध नहीं)", "No baseline saved yet.": "तुलना के लिए अभी कुछ सहेजा नहीं गया।", "No summary yet.": "अभी कोई सारांश नहीं।", "· likely true:": "· शायद सही:", "· likely false:": "· शायद गलत:", "· needs engineer:": "· इंजीनियर देखें:", "After": "बाद में", "Before": "पहले", "Code": "कोड", "File": "फ़ाइल", "Finding": "कमी", "Note": "टिप्पणी", "Obs.": "कमी", "Parameter": "किस चीज़ की", "Result": "परिणाम", "Reviewed": "देखी गईं", "Rows": "पंक्तियाँ", "Section": "हिस्सा", "Size": "आकार", "Text": "लिखा हुआ", "When": "कब", "Pages": "पेज", "Pages / sheets": "पेज / शीट", "Rejected %": "गलत %", "Replaced by": "इसकी जगह", "Machine-readable": "कंप्यूटर पढ़ सके", "Consultant says": "सलाहकार का कहना", "Letter wording": "पत्र में क्या लिखें", "Top risks": "सबसे बड़े खतरे", "Themes (root causes)": "असली वजहें", "What it verifies": "क्या जाँचता है", "Open full page": "पूरा पेज खोलें", "Check next:": "आगे देखें:", "Ask the consultant:": "सलाहकार से पूछें:", "None.": "कोई नहीं।", "Looking it up…": "खोज रहे हैं…", "Clear the filters": "छँटाई हटाएँ", "Engine:": "AI:", "Governing manual applied:": "लागू नियम पुस्तक:", "Agreement with your verdicts:": "आपके फ़ैसलों से कितना मेल:",
};
let lang = document.documentElement.lang === "hi" ? "hi" : "en";
// Every text on the page goes through t(): first the hand-written labels above, then the offline translation cache
// (IndicTrans2 on this machine, see src/translate.py), and anything not translated yet is queued and shown in English
// until it arrives. The logo, numbers, codes, ids and file names are never translated.
const MT = {};                 // English -> Hindi from the server
const OUTPUTS = new Set();     // Hindi we produced, so it is never sent back for translation
const pending = new Set();
let mtOff = false;             // set when the translator is not installed on this machine
const DEVA = /[ऀ-ॿ]/, LATIN2 = /[A-Za-z]{2}/;
const FILE = /\.(pdf|xlsx?|kmz|pptx|docx|csv|json|yaml)$/i;  // file names stay as they are on disk
const needsHindi = (s) => s && LATIN2.test(s) && !DEVA.test(s) && !OUTPUTS.has(s) && !FILE.test(s);
// Hindi for one text, or null while it is not known (queued for the translator when `queue`). A joined line such as
// "F001 · Ch. 138+690 · Curve at …" is translated part by part, so each title is translated once.
function hiText(k, queue) {
  const h = HI[k] ?? MT[k];
  if (h != null) return h;
  if (k.includes("\n")) {  // a tooltip listing several observations, one per line
    const hs = k.split("\n").map((p) => (p.trim() ? hiText(p.trim(), queue) ?? (needsHindi(p.trim()) ? null : p.trim()) : p));
    return hs.includes(null) ? null : hs.join("\n");
  }
  if (k.includes(" · ")) {
    const hs = k.split(" · ").map((p) => hiText(p, queue) ?? (needsHindi(p) ? null : p));
    return hs.includes(null) ? null : hs.join(" · ");
  }
  if (queue && needsHindi(k) && !mtOff) { pending.add(k); queueMT(); }
  return null;
}
// the Hindi for an English text whatever language is showing, so a node still in Hindi is known after switching back
const hiOf = (en) => { const k = String(en).trim(); const h = hiText(k, false); return h == null ? en : String(en).replace(k, h); };
function t(en) {
  if (lang !== "hi" || !en) return en;
  const k = String(en).trim();
  const h = hiText(k, true);
  if (h == null) return en;
  OUTPUTS.add(h);
  return String(en).replace(k, h);
}
let mtTimer = null, mtBusy = false;
function queueMT() { clearTimeout(mtTimer); mtTimer = setTimeout(flushMT, 40); }
async function flushMT() {
  if (mtBusy || !pending.size) return;
  mtBusy = true;
  const batch = [...pending].slice(0, 60);
  try {
    const got = await api("/api/translate", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ texts: batch }) });
    for (const k of batch) { MT[k] = got[k] ?? k; OUTPUTS.add(MT[k]); pending.delete(k); }
    translatePage();
  } catch (e) {
    mtOff = true; pending.clear();
    toast(lang === "hi" ? "अनुवाद इंजन उपलब्ध नहीं; कुछ पाठ अंग्रेज़ी में रहेगा" : "Translator not available");
  }
  mtBusy = false;
  if (pending.size) queueMT();
}

// Walk the page and translate every text node and label attribute. Originals are kept, so English comes back exactly.
const ORIG = new WeakMap(), ORIG_ATTR = new WeakMap(), ATTRS = ["placeholder", "title", "aria-label"];
const SKIP = ".brand b, code, .mono, .num, kbd, script, style, .stone-num, .mk-n, .sprite, [data-no-t], #tourTitle, #tourBody";
function translatePage(root = document.body) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (n.parentElement?.closest(SKIP) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) });
  for (let n; (n = walker.nextNode());) {
    const cur = n.nodeValue;
    if (!cur.trim()) continue;
    let en = ORIG.get(n);
    if (en == null || (cur !== en && cur !== hiOf(en))) { en = cur; ORIG.set(n, en); }  // node re-used with new text
    const want = lang === "hi" ? t(en) : en;
    if (want !== cur) n.nodeValue = want;
    const el = n.parentElement;  // machine-translated content shows its English original on hover
    if (lang === "hi" && want !== en && MT[en.trim()] && !el.title) { el.title = en.trim(); el.dataset.mtTitle = "1"; }
    if (lang !== "hi" && el.dataset.mtTitle) { el.removeAttribute("title"); delete el.dataset.mtTitle; }
  }
  for (const el of root.querySelectorAll("[placeholder], [title], [aria-label]")) {
    if (el.closest(SKIP) || el.dataset.mtTitle) continue;
    let o = ORIG_ATTR.get(el); if (!o) { o = {}; ORIG_ATTR.set(el, o); }
    for (const a of ATTRS) {
      const cur = el.getAttribute(a); if (cur == null) continue;
      if (o[a] == null || (cur !== o[a] && cur !== hiOf(o[a]))) o[a] = cur;
      const want = lang === "hi" ? t(o[a]) : o[a];
      if (want !== cur) el.setAttribute(a, want);
    }
  }
}
let pageTimer = null;
new MutationObserver(() => { if (lang === "hi") { clearTimeout(pageTimer); pageTimer = setTimeout(() => translatePage(), 0); } })
  .observe(document.body, { childList: true, subtree: true, characterData: true });
async function loadHindi() {
  if (Object.keys(MT).length || mtOff) return;
  try { Object.assign(MT, await api("/api/hi")); for (const v of Object.values(MT)) OUTPUTS.add(v); } catch { mtOff = true; }
}

function applyLabels() {
  translatePage();
  const dark = document.documentElement.dataset.theme === "dark";
  $("#langBtn").title = lang === "hi" ? "Show English" : "हिंदी में दिखाएँ";
  $("#langBtn").setAttribute("aria-label", $("#langBtn").title);
  $("#themeBtn").title = lang === "hi" ? (dark ? "लाइट थीम" : "डार्क थीम") : (dark ? "Switch to the light theme" : "Switch to the dark theme");
  $("#themeBtn").setAttribute("aria-label", $("#themeBtn").title);
}

let all = [], docs = {}, shown = [], selId = null, PID = "";
const off = new Set();  // severities switched off

async function api(url, opts = {}) {
  const r = await fetch(url, { ...opts, headers: { ...(opts.headers || {}), ...(PID ? { "X-Project": PID } : {}) } });
  if (r.status === 409) {
    const body = await r.clone().json().catch(() => ({}));
    if (body.detail === "project_changed") { projectChanged(); throw new Error(t("Another project was opened in another tab")); }
  }
  if (!r.ok) {  // FastAPI says why in "detail": show that sentence, not the raw JSON
    const text = await r.text();
    let detail = ""; try { detail = JSON.parse(text).detail; } catch { /* not JSON */ }
    throw new Error(typeof detail === "string" && detail ? detail : `${r.status} ${text}`);
  }
  return r.json();
}
// another tab opened a different project: show that one rather than act on a project that is no longer open
let switching = false;
function projectChanged() {
  if (switching) return;
  switching = true;
  toast(t("Another project was opened in another tab; this page now shows it."));
  selId = null; clearFilters();
  load().then(route).finally(() => { switching = false; });
}
// downloads carry the project too
document.addEventListener("click", (e) => {
  const a = e.target.closest?.('a[href^="/api/"]');
  if (a && PID) { const u = new URL(a.getAttribute("href"), location.href); u.searchParams.set("p", PID); a.setAttribute("href", u.pathname + u.search); }
}, true);
function toast(msg, undo) {
  const el = $("#toast");
  el.innerHTML = `<span>${esc(msg)}</span><button type="button">${undo ? esc(t("Undo")) : ""}</button>`;
  el.querySelector("button").onclick = undo ? () => { el.classList.remove("show"); undo(); } : null;
  el.classList.add("show");
  clearTimeout(toast.h); toast.h = setTimeout(() => el.classList.remove("show"), undo ? 6000 : 1800);
}
function onlySeverity(sev) { off.clear(); for (const s of SEV) if (s !== sev) off.add(s); }

// ---------------------------------------------------------------- load

async function load() {
  const p = await api("/api/project");  // which project is open decides what the rest of the requests are about
  $("#projName").textContent = p.name; PID = p.id; load.project = p;
  const f = await api("/api/findings");
  // the findings belong to the files as they were: say so when a file was added or replaced after the review
  $("#staleNote").hidden = !(p.stale && p.findings_updated);
  $("#staleNote").innerHTML = p.stale ? `<svg class="mk" width="18" height="18" aria-hidden="true"><use href="#mk-Major"/></svg>
    <span>${t("Files were added or replaced after this review; the findings are for the earlier files.")}</span><a class="btn small-btn" href="#run">${t("Run the review again")}</a>` : "";
  load.route = (p.name.match(/NH[-\s]?\d+\w*/i) || [""])[0];
  all = f.findings; docs = f.docs;
  api("/api/clauses").then((c) => {
    $("#badges").innerHTML = [`${c.manual}-${c.edition}`, `clause library ${c.version}`, p.findings_updated ? `run ${p.findings_updated.replace("T", " ")}` : "not run"]
      .map((b) => `<span>${esc(b)}</span>`).join("");
  }).catch(() => {});
  fillSelect("#fFamily", [...new Set(all.map((x) => x.family))].sort());
  fillSelect("#fDoc", [...new Set(all.flatMap((x) => x.evidence.map((e) => e.doc)))].sort(), docName);
  if (!selId && all.length) selId = all[0].finding_id;
  apply();
  refreshMap();
}
function fillSelect(sel, values, label = (v) => v) {
  const s = $(sel), keep = s.value;
  s.length = 1;
  for (const v of values) s.add(new Option(label(v), v));
  s.value = keep;
}

// ---------------------------------------------------------------- road band (overview and worklist)

function drawRoad(svg, { onPick, titles = false, labels = false }) {
  const W = svg.clientWidth || 900, H = svg.clientHeight || 124, pts = all.filter((f) => f.chainage != null);
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  svg.onclick = (e) => {  // a grouped mark opens its first observation, then the next one on each further click
    const u = e.target.closest?.("[data-ids]"); if (!u) return;
    const ids = u.dataset.ids.split(" "), i = ids.indexOf(selId);
    onPick(ids[i >= 0 ? (i + 1) % ids.length : 0]);
  };
  if (!pts.length) { svg.innerHTML = `<text class="lane-label" x="16" y="28">No observation carries a chainage yet.</text>`; svg._x = null; return; }
  const lo = Math.min(...pts.map((f) => f.chainage)), hi = Math.max(...pts.map((f) => f.chainage));
  const gut = labels && W >= 600 ? 72 : 24, padR = 20, span = W - gut - padR;
  const x = (m) => gut + ((m - lo) / (hi - lo || 1)) * span;
  const stoneH = 32, asphH = 12, asphY = H - stoneH - asphH - 4, top = 6;
  const laneH = (asphY - 4 - top) / SEV.length, s = Math.max(10, Math.min(17, laneH - 1)), cy = (i) => top + laneH * (i + 0.5);
  let g = "";
  if (gut > 30) SEV.forEach((sv, i) => { g += `<text class="lane-label" x="0" y="${cy(i) + 4}">${sv}</text>`; });
  g += `<rect class="asphalt" x="${gut - 12}" y="${asphY}" width="${span + 24}" height="${asphH}" rx="2"/>
        <line class="centre" x1="${gut - 6}" x2="${W - padR + 6}" y1="${asphY + asphH / 2}" y2="${asphY + asphH / 2}"/>`;
  const pxPerKm = span / ((hi - lo) / 1000 || 1), step = [1, 2, 5, 10, 20, 50].find((k) => k * pxPerKm >= 48) || 100;
  for (let t = Math.ceil(lo / 1000 / step) * step; t * 1000 <= hi; t += step)
    g += `<g transform="translate(${(x(t * 1000) - 13).toFixed(1)} ${asphY + asphH + 3})"><path class="stone-body" d="M1 29V13a12 12 0 0 1 24 0v16Z"/>
          <path class="stone-cap" d="M1.9 13a11.1 11.1 0 0 1 22.2 0Z"/><text class="stone-num" x="13" y="25.5" text-anchor="middle">${t}</text></g>`;
  // Marks closer than one mark width in a lane would overlap: draw them as one mark with a DIN count beside it.
  const clusters = [];
  for (const sev of [...SEV].reverse()) {  // Critical drawn last, on top
    let cur = null;
    for (const f of pts.filter((p) => p.severity === sev).sort((a, b) => a.chainage - b.chainage)) {
      const X = x(f.chainage);
      if (cur && X - cur.last < s + (cur.ids.length > 1 ? 10 : 2)) { cur.ids.push(f.finding_id); cur.xs.push(X); cur.last = X; }
      else { cur = { sev, ids: [f.finding_id], xs: [X], last: X, fs: [] }; clusters.push(cur); }
      cur.fs.push(f);
    }
  }
  for (const c of clusters) {
    const X = c.xs.reduce((a, b) => a + b, 0) / c.xs.length, Y = cy(SEV.indexOf(c.sev)), n = c.ids.length;
    g += `<circle class="ring" data-ring="${c.ids.join(" ")}" cx="${X.toFixed(1)}" cy="${Y.toFixed(1)}" r="${(s * 0.72).toFixed(1)}"/>`;
    const tip = c.fs.map((f) => `${f.finding_id} · Ch. ${km(f.chainage)} · ${f.title}`).join("\n");
    g += `<use href="#mk-${c.sev}" data-id="${c.ids[0]}" data-ids="${c.ids.join(" ")}" x="${(X - s / 2).toFixed(1)}" y="${(Y - s / 2).toFixed(1)}"
          width="${s}" height="${s}">${titles ? `<title>${esc(tip)}</title>` : ""}</use>${n > 1 ? `<text class="mk-n" x="${(X + s / 2 + 1).toFixed(1)}" y="${(Y + 1).toFixed(1)}">${n}</text>` : ""}`;
  }
  g += `<g class="pin" style="opacity:0"><line x1="0" x2="0" y1="${top}" y2="${asphY}"/><rect x="-30" y="${asphY - 3}" width="60" height="18" rx="3"/>
        <text x="0" y="${asphY + 10}" text-anchor="middle"></text></g>`;
  svg.innerHTML = g; svg._x = x;
}
function pinRoad(svg, id) {
  const pin = svg.querySelector(".pin"), f = all.find((x) => x.finding_id === id);
  for (const u of svg.querySelectorAll("use.on")) u.classList.remove("on");
  if (!pin || !svg._x || !f || f.chainage == null) { if (pin) pin.style.opacity = 0; return; }
  svg.querySelector(`use[data-ids~="${id}"]`)?.classList.add("on");
  pin.querySelector("text").textContent = km(f.chainage);
  pin.style.transform = `translate(${svg._x(f.chainage).toFixed(1)}px, 0)`; pin.style.opacity = 1;
}
function dimRoad(svg, filtered = true) {
  const visible = new Set((filtered ? shown : all).map((f) => f.finding_id)), byId = new Map(all.map((f) => [f.finding_id, f]));
  for (const u of svg.querySelectorAll("use[data-ids]")) {
    const ids = u.dataset.ids.split(" ");
    u.classList.toggle("dim", !ids.some((i) => visible.has(i)));
    u.classList.toggle("rej", ids.every((i) => byId.get(i)?.verdict === "false"));  // rejected observations fade off the road
  }
  for (const r of svg.querySelectorAll(".ring")) r.classList.toggle("conf", r.dataset.ring.split(" ").every((i) => byId.get(i)?.verdict === "true"));
}
function renderStrip() { const svg = $("#strip"); drawRoad(svg, { onPick: (id) => select(id) }); dimRoad(svg); pinRoad(svg, selId); }
function renderOvStrip() {
  const pts = all.filter((f) => f.chainage != null), kms = pts.map((f) => f.chainage / 1000);
  $("#roadTitle").textContent = lang === "hi" ? `${load.route || "सड़क"} के साथ` : `Along ${load.route || "the road"}`;
  if (pts.length) $("#roadTitle").textContent += ` · km ${Math.min(...kms).toFixed(1)}–${Math.max(...kms).toFixed(1)}`;
  const svg = $("#ovStrip"); drawRoad(svg, { titles: true, labels: true, onPick: (id) => { location.hash = "#review"; setTimeout(() => select(id), 0); } }); dimRoad(svg, false); }

// ---------------------------------------------------------------- filter + render

function apply() {
  const q = $("#q").value.trim().toLowerCase(), fam = $("#fFamily").value, doc = $("#fDoc").value, ver = $("#fVerdict").value, ai = $("#fAI").value;
  shown = all.filter((f) =>
    !off.has(f.severity) && (!fam || f.family === fam) && (!doc || f.evidence.some((e) => e.doc === doc)) &&
    (!ver || (ver === "none" ? !f.verdict : f.verdict === ver)) &&
    (!ai || (ai === "none" ? !f.ai : f.ai?.opinion === ai)) &&
    (!q || `${f.finding_id} ${f.title} ${f.detail} ${km(f.chainage)}`.toLowerCase().includes(q)));
  if (!shown.some((f) => f.finding_id === selId)) selId = shown[0]?.finding_id ?? null;
  renderSev(); renderList(); renderProgress(); renderDetail();
  if (!$("#view-review").hidden) renderStrip();
}

function renderSev() {
  $("#sevbar").innerHTML = SEV.map((s) => {
    const n = all.filter((f) => f.severity === s).length;
    return `<button type="button" class="chip" data-sev="${s}" aria-pressed="${!off.has(s)}" title="Show or hide ${s} observations">${mark(s)}<b>${n}</b>${t(s)}</button>`;
  }).join("");
}

function renderList() {
  const filtered = shown.length !== all.length;
  $("#count").innerHTML = `${shown.length} ${t("of")} ${all.length} ${t("observations")} · ${t("by chainage")}${filtered ? ` · <a href="#" id="clearFilters">${t("clear filters")}</a>` : ""}` +
    (filtered && shown.length > 1 ? `<span class="bulk">${t("Mark these")} ${shown.length}: <button type="button" data-bulk="true">${t("Confirm")}</button><button type="button" data-bulk="false">${t("Reject")}</button></span>` : "");
  $("#items").innerHTML = shown.length ? shown.map((f) => `
    <li data-id="${f.finding_id}" role="option" aria-selected="${f.finding_id === selId}" class="v-${f.verdict || "none"}${f.finding_id === selId ? " sel" : ""}">
      ${plate(f)}
      <div><div class="t">${mark(f.severity)}<span>${esc(f.title)}</span></div>
        <div class="m">${f.finding_id} · ${esc(where(f.evidence[0]) || f.family)} ${aiTag(f)}</div></div>
      ${f.verdict ? `<span class="v ${f.verdict}">${t(VERDICT_TXT[f.verdict])}</span>` : "<span></span>"}
    </li>`).join("")
    : `<li class="none"><div class="empty-state">No observation matches these filters. <a href="#" id="clearFilters2">Clear the filters</a>.</div></li>`;
}

function renderProgress() {
  const done = all.filter((f) => f.verdict).length;
  $("#progBar").style.width = `${all.length ? (100 * done) / all.length : 0}%`;
  $("#progTxt").textContent = `${done} / ${all.length} ${t("decided")}`;
  const conf = all.filter((f) => f.verdict === "true").length;
  $("#xlsxBtn").title = $("#letterBtn").title = `${conf} confirmed observation(s); hold Shift on Excel register to include all`;
  const crit = all.filter((x) => x.severity === "Critical" && x.verdict !== "false").length, gate = $("#boardGate");
  $("#navCount").textContent = crit || "";
  gate.className = `boardgate ${!all.length ? "" : crit ? "blocked" : "clear"}`;
  gate.href = crit ? "#review" : "#overview";
  gate.innerHTML = !all.length ? "" : crit ? `${t("Approval blocked")} · <span class="num">${crit}</span> ${t("Critical")}` : t("No open Critical");
}

const markNum = (v) => esc(v).replace(/\d[\d,]*(?:\.\d+)?/, (n) => `<mark>${n}</mark>`);  // the cited figure, as on the comp
// the full page with the cited value framed (the rest dimmed), when the evidence box is known
const pageUrl = (e, sev) => `/api/page/${e.doc}/${e.page}.png?p=${PID}${e.bbox ? `&mark=${e.bbox.join(",")}&sev=${encodeURIComponent(sev || "Major")}` : ""}`;
function evidenceCard(e, sev) {
  if (e.xlsx && !e.crop) return `<figure class="ev"><header><b>${esc(docName(e.doc))}</b></header>
    <div class="sheet"><span class="sheet-at">${esc(e.found_by || where(e))}</span>
      <div class="sheet-val">${e.value ? markNum(e.value) : esc(e.item_id || "")}</div></div></figure>`;
  const img = e.crop ? `<img src="/crops/${encodeURIComponent(e.crop.split(/[\\/]/).pop())}?p=${PID}" data-full="${e.xlsx ? "" : pageUrl(e, sev)}"
    alt="Evidence from ${esc(docName(e.doc))}, page ${e.page}" loading="lazy">` : "";
  const open = !e.xlsx ? `<a href="#" data-page="${pageUrl(e, sev)}">Open full page</a>` : "";
  return `<figure class="ev"><header><b>${esc(where(e))}</b>${open}</header>
    ${img || `<div class="ptr">${e.xlsx ? "Open the file at this location." : "Open the full page."}</div>`}
    ${e.value ? `<figcaption>Value read: ${esc(e.value)}${e.found_by && e.xlsx ? ` · ${esc(e.found_by)}` : ""}</figcaption>` : ""}</figure>`;
}

function renderDetail() {
  const f = all.find((x) => x.finding_id === selId), el = $("#detail");
  if (!f) { el.innerHTML = `<p class="empty">${all.length ? "No observation matches the filters." : "No findings yet: run the review."}</p>`; return; }
  el.innerHTML = `<div class="dgrid"><div>
    <div class="meta"><span class="sevtag">${mark(f.severity, 18)}${t(f.severity)}</span>
      <span class="mono">${f.finding_id}</span><span>${esc(f.family)}</span>
      ${f.chainage != null ? `<span class="num">Ch. ${km(f.chainage)}</span>` : ""}<span>confidence ${esc(f.confidence)}</span>
      <span class="machine" title="Raised by a deterministic rule; the officer decides">machine-generated · for officer review</span></div>
    <h2 class="ftitle">${esc(f.title)}</h2>
    <p>${esc(f.detail)}</p>
    <dl class="req"><dt>${t("Requirement")}</dt><dd>${esc(f.rule)}</dd><dt>${t("Suggested action")}</dt><dd>${esc(f.suggested_action)}</dd></dl>
    <div class="verdict" role="group" aria-label="Officer verdict">
      ${["true", "false", "unsure"].map((v) => `<button class="btn ${v}${v === "true" ? " primary" : ""}${f.verdict === v ? " on" : ""}" data-v="${v}"
        aria-pressed="${f.verdict === v}" title="${VERDICT_BTN[v]} (${VERDICT_KEY[v]})">${t(f.verdict === v ? VERDICT_TXT[v] : VERDICT_BTN[v])} <kbd>${VERDICT_KEY[v]}</kbd></button>`).join("")}
    </div>
    <textarea id="remarks" rows="2" aria-label="Remarks" placeholder="${lang === "hi" ? "टिप्पणी" : "Remarks"}">${esc(f.remarks)}</textarea>
    ${aiBox(f)}
  </div>
  <div class="evidence">${f.evidence.map((e) => evidenceCard(e, f.severity)).join("") || `<div class="empty-state">No evidence location recorded.</div>`}</div></div>`;
}

function aiBox(f) {
  const a = f.ai;
  if (!a) return "";
  const g = a.guard || {};
  return `<div class="aibox ${a.opinion}">
    <div class="aihead"><b>AI second opinion: ${AI_TXT[a.opinion]}</b><span class="muted">confidence ${Math.round(a.confidence * 100)}% · ${esc(a.model)}</span></div>
    <p>${esc(a.reason)}</p>
    <p class="muted"><b>Check next:</b> ${esc(a.check_next)}</p>
    ${a.letter_text ? `<details><summary>Letter wording</summary><p>${esc(a.letter_text)}</p></details>` : ""}
    ${g.letter_rejected ? `<p class="muted">Letter wording rejected by the number guard (${esc(g.letter_rejected.join(", "))} not in the evidence).</p>` : ""}
    ${g.reason_unverified_numbers ? `<p class="muted">Unverified numbers in the reason: ${esc(g.reason_unverified_numbers.join(", "))}.</p>` : ""}
    </div>`;
}

// ---------------------------------------------------------------- actions

function select(id, scroll = true) {
  selId = id; renderDetail();
  for (const li of document.querySelectorAll("#items li[data-id]")) {
    const on = li.dataset.id === id; li.classList.toggle("sel", on); li.setAttribute("aria-selected", on);
  }
  pinRoad($("#strip"), id);
  if (scroll) document.querySelector(`#items li[data-id="${id}"]`)?.scrollIntoView({ block: "nearest" });
}
function move(d) {
  const i = shown.findIndex((f) => f.finding_id === selId);
  const n = shown[Math.max(0, Math.min(shown.length - 1, i + d))];
  if (n) select(n.finding_id);
}
async function putVerdict(f, verdict, remarks) {
  await api(`/api/verdicts/${f.finding_id}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ verdict, remarks }) });
  f.verdict = verdict; f.remarks = remarks;
}
function afterVerdicts() { renderProgress(); renderList(); renderDetail(); dimRoad($("#strip")); refreshMap(); }
let lastChange = null;  // [{f, verdict, remarks}] as they were before the last verdict action
async function undo() {
  if (!lastChange) return;
  const back = lastChange; lastChange = null;
  try { for (const x of back) await putVerdict(x.f, x.verdict, x.remarks); }
  catch (e) { return toast(`Not undone: ${e.message}`); }
  afterVerdicts(); select(back[0].f.finding_id);
  toast(`${t("Undo")}: ${back.length === 1 ? back[0].f.finding_id : back.length + " " + t("observations")}`);
}
async function setVerdict(v) {
  const f = all.find((x) => x.finding_id === selId); if (!f) return;
  const verdict = f.verdict === v ? "" : v, remarks = $("#remarks")?.value ?? f.remarks, before = [{ f, verdict: f.verdict || "", remarks: f.remarks }];
  try { await putVerdict(f, verdict, remarks); } catch (e) { return toast(`Not saved: ${e.message}`); }
  lastChange = before;
  toast(verdict ? `${f.finding_id} · ${t(VERDICT_TXT[verdict])}` : `${f.finding_id} cleared`, undo);
  afterVerdicts();
  if (verdict) move(1);
}
async function bulkVerdict(v) {
  const targets = shown.filter((f) => f.verdict !== v);
  if (!targets.length) return toast("Nothing to change");
  if (!confirm(`${t(VERDICT_BTN[v])}: ${targets.length} ${t("observations")}?\n\nEach one is written to the audit trail separately. You can undo this straight after.`)) return;
  const before = targets.map((f) => ({ f, verdict: f.verdict || "", remarks: f.remarks }));
  let done = 0;
  try { for (const f of targets) { await putVerdict(f, v, f.remarks); done++; } }
  catch (e) { toast(`Stopped after ${done}: ${e.message}`); }
  lastChange = before.slice(0, done);
  afterVerdicts();
  if (done) toast(`${done} ${t("observations")} · ${t(VERDICT_TXT[v])}`, undo);
}
async function saveRemarks() {
  const f = all.find((x) => x.finding_id === selId), r = $("#remarks"); if (!f || !r || r.value === f.remarks) return;
  if (!f.verdict) { f.remarks = r.value; return toast("Choose Confirm, Reject or Unsure to save the remark"); }
  await api(`/api/verdicts/${f.finding_id}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ verdict: f.verdict, remarks: r.value }) });
  f.remarks = r.value; toast("Remark saved");
}
async function openImage(src) {
  const img = $("#modalImg"), body = $("#modal .modal-body");
  $("#modal").hidden = false; $("#modalClose").focus();
  if (!/[?&]mark=/.test(src)) { img.src = src; img.hidden = false; return; }
  // a framed page: fetch it to read where the frame is (X-Mark), then scroll the frame into the middle
  img.hidden = true;
  try {
    const r = await fetch(src); if (!r.ok) throw new Error(r.statusText);
    const [fx, fy] = (r.headers.get("X-Mark") || "0.5,0.5").split(",").map(Number);
    if (img.dataset.blob) URL.revokeObjectURL(img.dataset.blob);
    img.src = img.dataset.blob = URL.createObjectURL(await r.blob());
    await img.decode(); img.hidden = false;
    body.scrollLeft = fx * img.naturalWidth - body.clientWidth / 2;
    body.scrollTop = fy * img.naturalHeight - body.clientHeight / 2;
  } catch { img.src = src.replace(/&mark=[^&]*&sev=[^&]*/, ""); img.hidden = false; }
}
function clearFilters() { off.clear(); for (const id of ["#q", "#fFamily", "#fDoc", "#fVerdict", "#fAI"]) $(id).value = ""; apply(); }

$("#items").addEventListener("click", (e) => { const li = e.target.closest("li[data-id]"); if (li) select(li.dataset.id, false); });
$("#count").addEventListener("click", (e) => {
  if (e.target.id === "clearFilters") { e.preventDefault(); clearFilters(); }
  const b = e.target.closest("button[data-bulk]"); if (b) bulkVerdict(b.dataset.bulk);
});
$("#items").addEventListener("click", (e) => { if (e.target.id === "clearFilters2") { e.preventDefault(); clearFilters(); } });
$("#sevbar").addEventListener("click", (e) => { const c = e.target.closest(".chip"); if (!c) return; off.has(c.dataset.sev) ? off.delete(c.dataset.sev) : off.add(c.dataset.sev); apply(); });
$("#strip").addEventListener("mousemove", (e) => {
  const tip = $("#stripTip"), ids = e.target.closest?.("[data-ids]")?.dataset.ids.split(" ") || [];
  const fs = ids.map((i) => all.find((x) => x.finding_id === i)).filter(Boolean);
  if (!fs.length) { tip.style.display = "none"; return; }
  tip.textContent = fs.slice(0, 6).map((f) => `${f.finding_id} · Ch. ${km(f.chainage)} · ${f.title}`).join("\n") + (fs.length > 6 ? `\n+${fs.length - 6} more` : "");
  tip.style.display = "block";
  const box = $(".revroad").getBoundingClientRect();
  tip.style.left = `${Math.max(4, Math.min(e.clientX - box.left + 12, box.width - 380))}px`; tip.style.top = `${e.clientY - box.top + 14}px`;
});
$("#strip").addEventListener("mouseleave", () => { $("#stripTip").style.display = "none"; });
$("#boardGate").addEventListener("click", () => { if ($("#boardGate").classList.contains("blocked")) { onlySeverity("Critical"); setTimeout(apply, 0); } });
$("#detail").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-v]"); if (b) return setVerdict(b.dataset.v);
  const a = e.target.closest("a[data-page]"); if (a) { e.preventDefault(); return openImage(a.dataset.page); }
  if (e.target.tagName === "IMG") openImage(e.target.dataset.full || e.target.src);
});
$("#detail").addEventListener("focusout", (e) => { if (e.target.id === "remarks") saveRemarks(); });
for (const id of ["#q", "#fFamily", "#fDoc", "#fVerdict", "#fAI"]) $(id).addEventListener("input", apply);
$("#modal").addEventListener("click", (e) => { if (e.target.id === "modal" || e.target.closest("#modalClose")) $("#modal").hidden = true; });
$("#xlsxBtn").addEventListener("click", (e) => { if (e.shiftKey) { e.preventDefault(); location.href = $("#xlsxBtn").href.replace("scope=true", "scope=all"); } });

document.addEventListener("keydown", (e) => {
  if (e.target.matches?.("input, textarea, select")) { if (e.key === "Escape") e.target.blur(); return; }
  if (!$("#modal").hidden) { if (e.key === "Escape") $("#modal").hidden = true; return; }
  if ((location.hash || "#projects") !== "#review" || e.ctrlKey || e.metaKey || e.altKey) return;
  const k = e.key.toLowerCase();
  if (k === "j" || e.key === "ArrowDown") { e.preventDefault(); move(1); }
  else if (k === "k" || e.key === "ArrowUp") { e.preventDefault(); move(-1); }
  else if (k === "t") setVerdict("true");
  else if (k === "f") setVerdict("false");
  else if (k === "u") setVerdict("unsure");
  else if (e.key === "/") { e.preventDefault(); $("#q").focus(); }
  else if (k === "z") undo();
});
let resizeT;
window.addEventListener("resize", () => { clearTimeout(resizeT); resizeT = setTimeout(() => {
  if (!$("#view-review").hidden) renderStrip();
  if (!$("#view-overview").hidden) renderOvStrip();
}, 80); });

// ---------------------------------------------------------------- road map (plan and 3-D corridor)
// Everything is drawn from the KMZ; map tiles are optional and off by default,
// so the map works without the internet.
let alignment = null, alignFor = null, plan = null, corridor = null;
let mapMode = localStorage.getItem("ms-map-mode") || "2d";
const TILES = {
  street: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png", "© OpenStreetMap contributors"],
  satellite: ["https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", "Imagery © Esri"],
};
const KIND_NAME = { box_culvert: "Box culvert", pipe_culvert: "Pipe culvert", minor_bridge: "Minor bridge", major_bridge: "Major bridge",
  vup: "Vehicular underpass", lvup: "Light vehicular underpass", pup: "Pedestrian underpass", junction: "Junction", flyover: "Flyover" };
const cssVar = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
const sevColours = () => ({ Critical: cssVar("--crit"), Major: cssVar("--major"), Minor: cssVar("--minor"), Advisory: cssVar("--adv") });

function loadAsset(tag, attrs) {
  return new Promise((ok, no) => {
    const el = Object.assign(document.createElement(tag), attrs);
    el.onload = ok; el.onerror = () => no(new Error(`${t("Could not load")} ${attrs.src || attrs.href}`));
    document.head.append(el);
  });
}

// plan point at a chainage, between the 100 m stations
function alongRoad(ch) {
  const st = alignment.stations;
  if (ch == null || ch < st[0].ch - 50 || ch > st[st.length - 1].ch + 50) return null;
  let i = st.findIndex((s) => s.ch >= ch); if (i <= 0) i = i === 0 ? 1 : st.length - 1;
  const a = st[i - 1], b = st[i], u = b.ch === a.ch ? 0 : Math.max(0, Math.min(1, (ch - a.ch) / (b.ch - a.ch)));
  return [a.lat + u * (b.lat - a.lat), a.lon + u * (b.lon - a.lon)];
}

function mapInfo(sel) {
  const box = $("#mapInfo");
  if (sel?.findings) {
    box.innerHTML = `<h3>${sel.findings.length > 1 ? `${sel.findings.length} ${t("observations")} · ${t("within")} 150 m` : t("Observation")}</h3>` +
      sel.findings.map((f) => `<button type="button" class="mapf" data-goto="${esc(f.finding_id)}">
        <span class="sevtag">${mark(f.severity, 16)}${t(f.severity)}</span><span class="num">${esc(f.finding_id)} · Ch. ${km(f.chainage)}</span>
        <b>${esc(f.title)}</b>${f.verdict ? `<span class="muted small">${t(VERDICT_TEXT[f.verdict] || f.verdict)}</span>` : ""}</button>`).join("");
  } else if (sel?.structure) {
    const s = sel.structure, near = all.filter((f) => f.chainage != null && Math.abs(f.chainage - s.ch) <= 60).length;
    box.innerHTML = `<h3>${t(kindName(s.kind))}</h3><p class="num">Ch. ${km(s.ch)}</p>
      ${structFacts(s.attrs || {}).length ? `<p>${structFacts(s.attrs || {}).map(esc).join(" · ")}</p>` : ""}
      <p class="muted small">${esc(docName(s.doc))}${s.page ? `, ${t("page")} ${esc(s.page)}` : ""}</p>
      <p class="small">${near ? `${near} ${t(near > 1 ? "observations" : "observation")} ${t("within")} 60 m` : t("No observation within 60 m")}</p>
      <button type="button" class="btn primary" data-struct="${s.ch}" data-kind="${esc(s.kind)}">${t("Open analysis")}</button>`;
  } else {
    const st = alignment.stations, onRoad = all.filter((f) => f.chainage != null && alongRoad(f.chainage)).length;
    box.innerHTML = `<h3>${t("Alignment")}</h3><p class="num">Ch. ${km(st[0].ch)} – ${km(st[st.length - 1].ch)}</p>
      <p>${onRoad} ${t("of")} ${all.length} ${t("observations carry a chainage on this road.")}</p>
      <p class="muted small">${t("Click a marker to see its observations, or a culvert, bridge or underpass to open its analysis.")}</p>`;
  }
}
$("#mapInfo").addEventListener("click", (e) => {
  const s = e.target.closest("[data-struct]"); if (s) return openStructure(+s.dataset.struct, s.dataset.kind);
  const b = e.target.closest("[data-goto]"); if (!b) return;
  location.hash = "#review"; setTimeout(() => select(b.dataset.goto), 0);
});

// ---------- structure analysis: one culvert, bridge or underpass across every document
const kindName = (k) => KIND_NAME[k] || (k || "").replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
const num = (v) => (Number.isInteger(+v) ? String(+v) : String(+(+v).toFixed(2)));
function structFacts(a) {
  const out = [];
  if (a.span) out.push(`${a.span_nos ? `${num(a.span_nos)} × ` : ""}${num(a.span)} m`);
  if (a.total_clear_vent_m) out.push(`${t("vent")} ${num(a.total_clear_vent_m)} m`);
  if (a.width) out.push(`${t("width")} ${num(a.width)} m`);
  if (a.skew) out.push(`${t("skew")} ${num(a.skew)}°`);
  for (const k of ["new_reconstruction", "crossing_type", "remarks"]) if (a[k]) out.push(String(a[k]));
  return out;
}
const ATTR_SKIP = new Set(["culvert_type", "sr"]);
function attrRows(a) {
  return Object.entries(a).filter(([k, v]) => v != null && v !== "" && !ATTR_SKIP.has(k))
    .map(([k, v]) => `<span><i>${esc(k.replace(/_/g, " "))}</i> ${esc(typeof v === "number" ? num(v) : v)}</span>`).join("");
}
async function openStructure(ch, kind) {
  const dlg = $("#structDlg");
  $("#sdTitle").textContent = t(kindName(kind)); $("#sdSub").textContent = `Ch. ${km(ch)}`;
  $("#sdBody").innerHTML = `<p class="muted">${t("Reading every document for this chainage…")}</p>`;
  $("#sdView").hidden = true;
  if (!dlg.open) dlg.showModal();
  let d;
  try { d = await api(`/api/structure?ch=${ch}&kind=${encodeURIComponent(kind || "")}`); }
  catch (err) { $("#sdBody").innerHTML = `<p>${esc(err.message)}</p>`; return; }
  const byDoc = new Map();
  for (const p of d.pages) (byDoc.get(p.code) || byDoc.set(p.code, []).get(p.code)).push(p);
  const missing = Object.keys(docs).filter((c) => !byDoc.has(c));
  const rec = d.records.map((r) => `<tr><td>${esc(r.document)}<div class="muted small">${t("page")} ${esc(r.page)}${r.section ? ` · §${esc(r.section)}` : ""}${r.table ? ` · ${esc(r.table)}` : ""}</div></td>
      <td>${esc(t(kindName(r.kind)))}<div class="num small">Ch. ${km(r.ch_start)}${r.ch_end !== r.ch_start ? ` – ${km(r.ch_end)}` : ""}</div></td>
      <td class="sdattrs">${attrRows(r.attrs)}</td></tr>`).join("");
  const obs = d.findings.map((f) => `<button type="button" class="mapf" data-goto="${esc(f.finding_id)}">
      <span class="sevtag">${mark(f.severity, 16)}${t(f.severity)}</span><span class="num">${esc(f.finding_id)} · Ch. ${km(f.chainage)}${f.cites ? ` · ${t("cites this structure")}` : ""}</span>
      <b>${esc(f.title)}</b>${f.detail ? `<span class="small">${esc(f.detail)}</span>` : ""}${f.verdict ? `<span class="muted small">${t(VERDICT_TEXT[f.verdict])}</span>` : ""}</button>`).join("");
  const pages = [...byDoc.values()].map((ps) => `<div class="sddoc"><b>${esc(ps[0].document)}</b>${ps.slice(0, 4).map((p) => `
      <div class="sdpage"><span class="num">${typeof p.page === "number" ? `${t("page")} ${p.page}` : esc(p.page)}${p.read_by_ocr ? ` · ${t("read by OCR")}` : ""}</span>
        ${typeof p.page === "number" && /^\d+$/.test(String(p.page)) ? `<a href="#" data-page="/api/page/${esc(p.code)}/${p.page}.png?p=${PID}">${t("Open page")}</a>` : ""}
        <p class="small">${esc(p.snippet)}</p></div>`).join("")}</div>`).join("");
  $("#sdBody").innerHTML = `
    <div class="sdsum">
      <div><span class="kpi-n">${d.records.length}</span><span>${t("schedule records")}</span></div>
      <div><span class="kpi-n">${byDoc.size} / ${Object.keys(docs).length}</span><span>${t("documents mention this chainage")}</span></div>
      <div><span class="kpi-n">${d.findings.length}</span><span>${t("observations on it")}</span></div>
    </div>
    <h3>${t("What the schedules say")}</h3>
    ${rec ? `<table class="grid sdtable"><tbody>${rec}</tbody></table>` : `<p class="muted">${t("No schedule record at this chainage.")}</p>`}
    <h3>${t("Observations")}</h3>
    ${obs || `<p class="muted">${t("No observation on this structure: the documents agree on it as far as the checks read them.")}</p>`}
    <h3>${t("Pages that mention")} Ch. ${esc(d.label)}</h3>
    ${pages || `<p class="muted">${t("No page mentions this chainage.")}</p>`}
    ${missing.length ? `<p class="muted small">${t("Not mentioned in")}: ${missing.map((c) => esc(docName(c))).join(", ")}</p>` : ""}`;
}
$("#sdClose").addEventListener("click", () => $("#structDlg").close());
$("#structDlg").addEventListener("click", (e) => {
  if (e.target === e.currentTarget) return e.currentTarget.close();  // click on the backdrop
  const a = e.target.closest("a[data-page]");
  if (a) {  // the page opens inside the dialog (a modal dialog sits above the page viewer)
    e.preventDefault();
    $("#sdView").hidden = false; $("#sdViewImg").src = a.dataset.page; $("#sdView").scrollIntoView({ block: "start" });
    return $("#sdViewBack").focus();
  }
  if (e.target.closest("#sdViewBack")) { $("#sdView").hidden = true; $("#sdViewImg").removeAttribute("src"); return; }
  const b = e.target.closest("[data-goto]");
  if (b) { e.currentTarget.close(); location.hash = "#review"; setTimeout(() => select(b.dataset.goto), 0); }
});
const VERDICT_TEXT = { true: "Confirmed", false: "Rejected", unsure: "Unsure" };

async function drawPlan() {
  if (!window.L) {
    await loadAsset("link", { rel: "stylesheet", href: "/static/vendor/leaflet/leaflet.css" });
    await loadAsset("script", { src: "/static/vendor/leaflet/leaflet.js" });
  }
  if (plan) { plan.map.invalidateSize(); return; }
  const st = alignment.stations, col = sevColours();
  const map = L.map("map2d", { preferCanvas: true, zoomSnap: 0.5, minZoom: 6, maxZoom: 18 });
  const line = st.map((s) => [s.lat, s.lon]);
  L.polyline(line, { color: cssVar("--asphalt"), weight: 9, opacity: 0.9, interactive: false }).addTo(map);
  L.polyline(line, { color: cssVar("--nh"), weight: 1.5, dashArray: "6 8", interactive: false }).addTo(map);
  for (const s of st.filter((s, i) => i === 0 || i === st.length - 1 || Math.round(s.ch) % 5000 === 0))
    L.marker([s.lat, s.lon], { interactive: false, icon: L.divIcon({ className: "kmpost", html: `km ${Math.floor(s.ch / 1000)}`, iconSize: null }) }).addTo(map);

  // structures sit under the observations: each layer gets its own pane and canvas
  map.createPane("structures").style.zIndex = 420; map.createPane("observations").style.zIndex = 650;
  const sRender = L.canvas({ pane: "structures" });
  const structures = L.layerGroup(alignment.structures.map((s) => {
    const at = alongRoad(s.ch);
    return at && L.circleMarker(at, { renderer: sRender, radius: 3.5, weight: 1.5, color: cssVar("--muted"), fillColor: cssVar("--panel"), fillOpacity: 1 })
      .bindTooltip(`${t(KIND_NAME[s.kind] || s.kind)} · Ch. ${km(s.ch)}`).on("click", () => mapInfo({ structure: s }));
  }).filter(Boolean));
  const curves = L.layerGroup(alignment.arcs.map((a) => {
    const pts = [alongRoad(a.from), ...st.filter((s) => s.ch > a.from && s.ch < a.to).map((s) => [s.lat, s.lon]), alongRoad(a.to)].filter(Boolean);
    return L.polyline(pts, { color: cssVar("--ok"), weight: 4 }).bindTooltip(`R ${Math.round(a.radius)} m · Ch. ${km(a.from)}`);
  }));
  const findingsLayer = L.layerGroup();
  plan = { map, structures, curves, findingsLayer, base: null, fRender: L.canvas({ pane: "observations" }) };
  placePlanFindings();
  map.fitBounds(L.latLngBounds(line), { padding: [24, 24] });
  setBase($("#mapBase").value);
  syncLayers();
}

function placePlanFindings() {
  if (!plan) return;
  const col = sevColours(), groups = new Map();
  plan.findingsLayer.clearLayers();
  // observations within 150 m share one marker, coloured by the most severe
  for (const f of all.filter((f) => f.chainage != null).sort((a, b) => a.chainage - b.chainage)) {
    const g = [...groups.values()].find((g) => Math.abs(g.ch - f.chainage) <= 150);
    g ? g.fs.push(f) : groups.set(f.finding_id, { ch: f.chainage, fs: [f] });
  }
  for (const g of groups.values()) {
    g.fs.sort((a, b) => SEV_ORDER.indexOf(a.severity) - SEV_ORDER.indexOf(b.severity));
    const at = alongRoad(g.fs.reduce((s, f) => s + f.chainage, 0) / g.fs.length); if (!at) continue;
    const open = g.fs.some((f) => f.verdict !== "false");
    L.circleMarker(at, { renderer: plan.fRender, radius: g.fs.length > 1 ? 9 : 7, color: "#fff", weight: 2, fillColor: col[g.fs[0].severity],
      fillOpacity: open ? 0.95 : 0.3 })
      .bindTooltip(g.fs.length > 1 ? `${g.fs.length} ${t("observations")} · Ch. ${km(g.ch)}` : `${g.fs[0].finding_id} · ${g.fs[0].title}`)
      .on("click", () => mapInfo({ findings: g.fs })).addTo(plan.findingsLayer);
  }
}
const SEV_ORDER = ["Critical", "Major", "Minor", "Advisory"];

function setBase(v) {
  localStorage.setItem("ms-map-base", v);
  if (corridor) groundFor3D(v);
  if (!plan) return;
  if (plan.base) { plan.map.removeLayer(plan.base); plan.base = null; }
  if (TILES[v]) plan.base = L.tileLayer(TILES[v][0], { attribution: TILES[v][1], maxZoom: 19 }).addTo(plan.map).bringToBack();
  $("#map2d").classList.toggle("tiles", !!TILES[v]);
}

function syncLayers() {
  const on = { findings: $("#layFindings").checked, structures: $("#layStructures").checked, curves: $("#layCurves").checked };
  if (plan) for (const [k, layer] of [["findings", plan.findingsLayer], ["structures", plan.structures], ["curves", plan.curves]])
    on[k] ? layer.addTo(plan.map) : plan.map.removeLayer(layer);
  corridor?.setLayers(on);
}

async function drawCorridor() {
  if (corridor) { corridor.resize(); return; }
  const { mount } = await import("/static/map3d.js");
  const col = sevColours();
  corridor = mount($("#map3d"), alignment, all, {
    colours: { ...col, ground: cssVar("--ground"), field: document.documentElement.dataset.theme === "dark" ? cssVar("--panel-2") : "#e5e8df", grid: cssVar("--line"), structure: cssVar("--muted"), ok: cssVar("--ok") },
    onPick: mapInfo,
    describe: (sel) => sel.findings
      ? (sel.findings.length > 1 ? `${sel.findings.length} ${t("observations")} · Ch. ${km(sel.findings[0].chainage)}` : `${sel.findings[0].finding_id} · ${sel.findings[0].title}`)
      : `${t(kindName(sel.structure.kind))} · Ch. ${km(sel.structure.ch)}${structFacts(sel.structure.attrs || {})[0] ? ` · ${structFacts(sel.structure.attrs)[0]}` : ""}`,
  });
  if (corridor && $("#mapBase").value !== "none") groundFor3D($("#mapBase").value);
  const at = parseFloat(new URLSearchParams(location.search).get("ch"));  // ?ch=138690 opens the corridor there
  if (corridor && at) corridor.focusChainage(at, +(new URLSearchParams(location.search).get("d")) || 14, true);
  if (!corridor) { $("#map3d").innerHTML = `<p class="mapempty">${t("The 3D view needs WebGL, which this browser has turned off. The plan shows the same observations.")}</p>`; return; }
  syncLayers();
}

// satellite or street imagery under the 3-D road; without the internet the plain ground stays
async function groundFor3D(v) {
  const note = $("#mapNote").textContent;
  if (v !== "none") $("#mapNote").textContent = t("Loading the map images…");
  try { await corridor.setBackground(v); }
  catch { toast(t("The map images could not be loaded (no internet?). The road is shown without them.")); $("#mapBase").value = "none"; corridor?.setBackground("none"); }
  finally { $("#mapNote").textContent = note; }
}

async function setMapMode(mode) {
  mapMode = mode; localStorage.setItem("ms-map-mode", mode);
  for (const b of document.querySelectorAll("#view-map .seg button")) { const on = b.dataset.mode === mode; b.classList.toggle("on", on); b.setAttribute("aria-pressed", on); }
  $("#map2d").hidden = mode !== "2d"; $("#map3d").hidden = mode !== "3d";
  $("#mapNote").textContent = mode === "3d" ? t("Drag to turn, scroll to zoom, right-drag to move. Road shades change where the cross-section (TCS) changes; heights are not to scale.") : "";
  try { mode === "2d" ? await drawPlan() : await drawCorridor(); } catch (err) { toast(err.message); }
}

async function loadMap() {
  if (alignFor !== PID) {
    plan?.map.remove(); plan = null; corridor?.dispose(); corridor = null;
    alignment = await api("/api/alignment"); alignFor = PID;
  }
  const none = !alignment.stations.length;
  $("#view-map .mapstage").classList.toggle("empty", none);
  if (none) {
    $("#map2d").hidden = $("#map3d").hidden = true;
    $("#mapInfo").innerHTML = `<h3>${t("No alignment KMZ")}</h3><p>${t("Add the alignment KMZ on the Documents page to see the road and its observations on a map.")}</p><a class="btn" href="#documents">${t("Add documents")}</a>`;
    return;
  }
  $("#geojsonBtn").href = `/api/alignment.geojson?p=${encodeURIComponent(PID)}`;
  const asked = new URLSearchParams(location.search).get("map");  // ?map=3d opens the corridor (for demo links)
  if (asked === "2d" || asked === "3d") mapMode = asked;
  const base = new URLSearchParams(location.search).get("base");  // ?base=satellite (demo links)
  if (base === "none" || TILES[base]) $("#mapBase").value = base;
  mapInfo(null);
  await setMapMode(mapMode);
}
// verdicts or a new run change the markers
function refreshMap() { if (alignFor !== PID) return; placePlanFindings(); corridor?.setFindings(all); }

$("#mapBase").value = localStorage.getItem("ms-map-base") || "none";
$("#mapBase").addEventListener("change", (e) => setBase(e.target.value));
for (const id of ["#layFindings", "#layStructures", "#layCurves"]) $(id).addEventListener("change", syncLayers);
document.querySelector("#view-map .seg").addEventListener("click", (e) => { const b = e.target.closest("[data-mode]"); if (b) setMapMode(b.dataset.mode); });

// ---------------------------------------------------------------- other views

const TITLES = { projects: "Projects", overview: "Overview", review: "Scrutiny findings", map: "Road map", coverage: "Check coverage", rules: "Clause library", ai: "AI second opinion",
  ask: "Ask the DPR", letter: "Review memorandum & letter", compare: "Revisions", documents: "Documents", run: "Run review", audit: "Audit trail" };
function route() {
  const v = TITLES[(location.hash || "#projects").slice(1)] ? (location.hash || "#projects").slice(1) : "overview";
  for (const s of document.querySelectorAll(".view")) s.hidden = s.id !== `view-${v}`;
  document.body.classList.toggle("home", v === "projects");  // the start screen: only the top bar and the projects
  for (const a of document.querySelectorAll("#tabs a")) {
    const on = a.getAttribute("href") === `#${v}`; a.classList.toggle("on", on);
    on ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current");
  }
  $("#pageTitle").textContent = t(TITLES[v]);
  document.querySelector("#tabs a.on")?.scrollIntoView({ inline: "nearest", block: "nearest" });
  document.title = `${t(TITLES[v])} · MargSutra`;
  if (v === "overview") loadOverview();
  if (v === "projects") loadProjects();
  if (v === "coverage") loadCoverage();
  if (v === "rules") loadRules();
  if (v === "documents") { loadProjDocs(); loadRegister(); }
  if (v === "review") renderStrip();
  if (v === "map") loadMap().catch((err) => toast(err.message));
  if (v === "compare") { loadCompare(); api("/api/compliance").then(renderCompliance); }
  if (v === "run") pollRun();
  if (v === "ai") loadAI();
  if (v === "letter") loadLetter();
  if (v === "ask") $("#chatQ").focus();
  if (v === "audit") loadAudit();
}
window.addEventListener("hashchange", route);
$("#themeBtn").addEventListener("click", () => {
  const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  document.documentElement.dataset.theme = next; localStorage.setItem("ms-theme", next); applyLabels();
  // the map takes its colours from the theme when drawn: draw it again
  plan?.map.remove(); plan = null; corridor?.dispose(); corridor = null;
  if (!$("#view-map").hidden && alignment?.stations.length) setMapMode(mapMode);
});
$("#langBtn").addEventListener("click", async () => {
  lang = lang === "hi" ? "en" : "hi"; document.documentElement.lang = lang; localStorage.setItem("ms-lang", lang);
  if (lang === "hi") await loadHindi();
  apply(); route(); applyLabels(); showWho();
  if (lang === "hi" && !localStorage.getItem("ms-mt-seen")) {
    localStorage.setItem("ms-mt-seen", "1");
    toast("निष्कर्षों का हिंदी पाठ मशीनी अनुवाद है (इसी कंप्यूटर पर)। मूल अंग्रेज़ी देखने के लिए पाठ पर माउस रखें।");
  }
});
$("#printBtn").addEventListener("click", () => window.print());
(lang === "hi" ? loadHindi() : Promise.resolve()).then(applyLabels);

async function loadCompare() {
  const c = await api("/api/compare"), out = $("#compareOut");
  if (!c.baseline) { $("#baselineState").innerHTML = ""; out.innerHTML = `<p class="muted">${t("Save in step 1 first.")}</p>`; return; }
  $("#baselineState").innerHTML = `<p class="muted small">${t("Saved")}: <span class="mono">${esc(c.baseline)}</span></p>`;
  const li = (xs) => xs.length ? `<ol>${xs.map((f) => `<li>${mark(f.severity)} ${esc(f.title)}</li>`).join("")}</ol>` : `<p class="muted">${t("None.")}</p>`;
  const changed = c.changed || [];
  out.innerHTML = `<p><b class="num">${c.open}</b> ${t("observations still open")}</p>
    <h3>${t("Resolved since the baseline")} (${c.resolved.length})</h3>${li(c.resolved)}
    <h3>${t("Value changed, problem remains")} (${changed.length})</h3>${changed.length ? `<table class="grid"><tr><th>Check</th><th>Chainage</th><th>Before</th><th>Now</th></tr>` +
      changed.map((x) => `<tr><td class="mono">${esc(x.check)}</td><td class="mono">${km(x.chainage)}</td><td>${esc(x.before)}</td><td>${esc(x.after)}</td></tr>`).join("") + "</table>" : `<p class="muted">${t("None.")}</p>`}
    <h3>${t("New in this run")} (${c.new.length})</h3>${li(c.new)}`;
}
$("#baselineBtn").addEventListener("click", async () => { await api("/api/baseline", { method: "POST" }); toast(t("Baseline saved")); loadCompare(); });

async function pollRun() {
  const r = await api("/api/run");
  const running = r.state === "running", done = Object.fromEntries(r.log.map((s) => [s.step, s]));
  const other = running && r.project && r.project !== PID;
  $("#runHead").textContent = other ? `${t("Running on another project")}: ${projName(r.project)}` : `${t("Review the DPR package")}: ${load.project?.name || ""}`;
  $("#runBtn").disabled = running;
  $("#runBtn").textContent = t(running ? "Running…" : "Run pipeline");
  $("#runLog").innerHTML = (r.steps || []).map((name) => {
    const s = done[name], now = running && r.step === name, st = s ? (s.ok ? "ok" : "no") : now ? "now" : "todo";
    return `<li class="${st}"><span class="dot"></span><span>${esc(t(name))}</span><span class="muted small num">${s ? `${s.seconds} s` : ""}</span>
      ${s && !s.ok ? `<div class="why muted small">${esc(s.output)}</div>` : ""}</li>`;
  }).join("");
  if (r.state === "running") setTimeout(pollRun, 1500);
  else if (r.state === "done" && pollRun.wasRunning) { toast(t("Review finished")); load(); }
  pollRun.wasRunning = r.state === "running";
}
$("#runBtn").addEventListener("click", async () => { await api("/api/run", { method: "POST" }); pollRun(); });

// ---------------------------------------------------------------- projects: one DPR each
// The start screen lists the projects (most recently opened first); opening one shows its pages. Its documents are
// added on its Documents page.

let projects = [], slots = [];
const projName = (id) => (projects.find((p) => p.id === id) || {}).name || id;
const when = (iso) => iso ? new Date(iso).toLocaleString(lang === "hi" ? "hi-IN" : "en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "";
// Which document a file is, from its name and type (the officer checks the match before anything uncertain is added)
const GUESS = [["schA", /sch(edule)?[\s_.-]*a\b/i], ["schB", /sch(edule)?[\s_.-]*b\b/i], ["schC", /sch(edule)?[\s_.-]*c\b/i], ["schD", /sch(edule)?[\s_.-]*d\b/i],
  ["tcsS", /tcs.*sch|sch.*tcs/i], ["tcsDWG", /tcs|cross[\s_-]*section/i], ["ppDWG", /plan.*profile|p\s*&\s*p\b|\bpnp\b/i], ["rfDWG", /furniture/i],
  ["curveXL", /curve|alignment/i], ["kmz", /./], ["costXL", /cost|boq|estimate|abstract/i], ["patsc", /./],
  ["pavRPT", /pavement|crust/i], ["trafRPT", /traffic/i], ["mainRPT", /main|dpr|report/i]];
const typeOk = (code, name) => (slots.find((s) => s.code === code)?.types || []).some((t) => name.toLowerCase().endsWith(t));
const guess = (name, taken) => (GUESS.find(([code, re]) => !taken.has(code) && typeOk(code, name) && re.test(name)) || [""])[0];

async function loadProjects() {
  const r = await api("/api/projects");
  projects = r.projects; slots = r.slots; loadProjects.running = r.running;
  renderProjects();
}

// "2 hours ago" in the page's language
const ago = (iso) => {
  if (!iso) return "";
  const sec = (new Date(iso) - Date.now()) / 1000, rtf = new Intl.RelativeTimeFormat(lang === "hi" ? "hi" : "en", { numeric: "auto" });
  for (const [u, n] of [["year", 31536000], ["month", 2592000], ["day", 86400], ["hour", 3600], ["minute", 60]]) if (Math.abs(sec) >= n) return rtf.format(Math.round(sec / n), u);
  return rtf.format(0, "minute");
};

function renderProjects() {
  const q = $("#projQ").value.trim().toLowerCase();
  const list = projects.filter((p) => !q || `${p.name} nh ${p.highway} nh-${p.highway}`.toLowerCase().includes(q));
  const running = loadProjects.running, own = projects.filter((p) => !p.builtin && !p.error).length;
  $("#projCount").textContent = `${projects.length} ${t(projects.length === 1 ? "project" : "projects")}`;
  $("#projList").innerHTML = list.map((p) => {
    if (p.error) return `<li class="broken"><div><b data-no-t>${esc(p.name)}</b><div class="muted small">${esc(p.error)}</div></div></li>`;
    const pct = p.findings ? Math.round((100 * p.decided) / p.findings) : 0;
    const state = running === p.id ? `<span class="pstate run">${t("Review running")}</span>`
      : !p.documents ? `<span class="pstate todo">${t("No files yet")}</span>`
      : !p.last_run ? `<span class="pstate todo">${t("Not reviewed yet")}</span>`
      : p.stale ? `<span class="pstate stale">${t("Files changed since the review")}</span>`
      : `<span class="pstate">${t("Reviewed")} ${esc(ago(p.last_run))}</span>`;
    const facts = [`${p.documents}/${p.slots} ${t("files")}`, ...(p.last_run ? [`${p.findings} ${t("observations")}`] : [])];
    return `<li class="prow${p.active ? " on" : ""}">
      <button type="button" class="popen" data-open="${esc(p.id)}">
        <span class="plate nhplate" aria-hidden="true">${p.highway ? `<small>NH</small>${esc(p.highway)}` : "—"}</span>
        <span class="pmain"><b data-no-t>${esc(p.name)}</b>
          <span class="pmeta">${p.active ? `<span class="tag on">${t("Open now")}</span>` : ""}${p.builtin ? `<span class="tag">${t("Sample DPR")}</span>` : ""}${state}<span class="muted">${facts.join(" · ")}</span></span>
          ${p.last_run ? `<span class="pprog"><span class="pbar"><i style="width:${pct}%"></i></span><span class="muted small">${pct}% ${t("decided")}</span></span>` : ""}</span>
        <span class="pcrit${p.critical_open ? " on" : ""}">${p.last_run ? `<b class="num">${p.critical_open}</b><small>${t("Critical open")}</small>` : ""}</span>
        <svg class="chev" width="10" height="16" viewBox="0 0 10 16" aria-hidden="true"><path d="m2 2 6 6-6 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
      </button>
      ${p.builtin ? `<span class="pmore-gap"></span>` : `<button type="button" class="pmore" data-more="${esc(p.id)}" aria-haspopup="menu" aria-label="${esc(t("More"))}: ${esc(p.name)}" title="${esc(t("More"))}">
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><circle cx="3" cy="8" r="1.5" fill="currentColor"/><circle cx="8" cy="8" r="1.5" fill="currentColor"/><circle cx="13" cy="8" r="1.5" fill="currentColor"/></svg></button>`}
    </li>`;
  }).join("") + (q && !list.length ? `<li class="none muted">${t("No project matches the search.")}</li>` : "")
    + (!q && !own ? `<li class="first"><button type="button" class="pnew" id="firstProj"><span class="pnew-plus" aria-hidden="true">+</span>
        <span><b>${t("Start your first review")}</b><span class="muted">${t("Create a project for a DPR and add its files. The sample above shows what a finished review looks like.")}</span></span></button></li>` : "");
}

async function openProject(id) {
  const p = projects.find((x) => x.id === id);
  switching = true;
  try {
    await api(`/api/projects/${encodeURIComponent(id)}/open`, { method: "POST" });
    selId = null; clearFilters(); await load();
  } finally { switching = false; }
  location.hash = p && p.last_run ? "#overview" : "#documents";  // a new project starts where its files are added
}

// the ⋯ menu of a row: rename, archive
let menuFor = null;
function closeMenu() { $("#pmenu").hidden = true; menuFor = null; document.querySelector('[data-more][aria-expanded="true"]')?.setAttribute("aria-expanded", "false"); }
$("#projList").addEventListener("click", (e) => {
  if (e.target.closest("#firstProj")) { newProject(); return; }
  const more = e.target.closest("[data-more]");
  if (more) {
    if (menuFor === more.dataset.more) { closeMenu(); return; }
    closeMenu(); menuFor = more.dataset.more; more.setAttribute("aria-expanded", "true");
    const m = $("#pmenu"), r = more.getBoundingClientRect(), host = $("#view-projects").getBoundingClientRect();
    m.hidden = false;
    m.style.top = `${r.bottom - host.top + 4}px`; m.style.left = `${r.right - host.left - m.offsetWidth}px`;
    m.querySelector("button").focus();
    return;
  }
  const b = e.target.closest("[data-open]"); if (!b) return;
  b.disabled = true; openProject(b.dataset.open).catch((err) => { b.disabled = false; toast(err.message); });
});
document.addEventListener("click", (e) => { if (menuFor && !e.target.closest("#pmenu, [data-more]")) closeMenu(); });
$("#pmenu").addEventListener("keydown", (e) => {
  const items = [...$("#pmenu").querySelectorAll("button")], i = items.indexOf(document.activeElement);
  if (e.key === "Escape") { const id = menuFor; closeMenu(); document.querySelector(`[data-more="${id}"]`)?.focus(); }
  if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); items[(i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length].focus(); }
});
$("#pmenu").addEventListener("click", (e) => {
  const act = e.target.closest("[data-act]")?.dataset.act, p = projects.find((x) => x.id === menuFor);
  closeMenu(); if (!p) return;
  if (act === "rename") newProject(p);
  if (act === "archive") {
    $("#archName").textContent = p.name; $("#archPath").textContent = `projects/archive/${p.id}-…`;
    $("#archDlg").dataset.id = p.id; $("#archDlg").showModal(); $("#archNo").focus();
  }
});
$("#archNo").addEventListener("click", () => $("#archDlg").close());
$("#archOk").addEventListener("click", async () => {
  const id = $("#archDlg").dataset.id, wasOpen = id === PID;
  $("#archOk").disabled = true;
  try {
    const r = await api(`/api/projects/${encodeURIComponent(id)}/archive`, { method: "POST" });
    $("#archDlg").close(); toast(`${t("Archived")}: ${r.archived_to}`);
    if (wasOpen) { switching = true; selId = null; clearFilters(); await load().finally(() => { switching = false; }); }
    loadProjects();
  } catch (err) { toast(err.message); } finally { $("#archOk").disabled = false; }
});
$("#projQ").addEventListener("input", renderProjects);

// one dialog creates a project or renames one
let editing = null;
function newProject(p = null) {
  editing = p;
  $("#npForm").reset();
  $("#npTitle").textContent = t(p ? "Rename project" : "New project");
  $("#npCreate").textContent = t(p ? "Save" : "Create project");
  if (p) { $("#npName").value = p.name; $("#npNH").value = p.highway; }
  $("#newProj").showModal(); $("#npName").focus(); $("#npName").select();
}
$("#newProjBtn").addEventListener("click", () => newProject());
$("#npCancel").addEventListener("click", () => $("#newProj").close());
$("#npForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const name = $("#npName").value.trim(); if (!name) return;
  const body = JSON.stringify({ name, highway: $("#npNH").value }), headers = { "Content-Type": "application/json" };
  $("#npCreate").disabled = true;
  try {
    if (editing) {
      await api(`/api/projects/${encodeURIComponent(editing.id)}`, { method: "PATCH", headers, body });
      $("#newProj").close();
      if (editing.id === PID) await load();
      loadProjects();
      return;
    }
    switching = true;
    const p = await api("/api/projects", { method: "POST", headers, body }).finally(() => { switching = false; });
    $("#newProj").close();
    switching = true;
    selId = null; clearFilters(); await load().finally(() => { switching = false; });
    toast(`${t("Project created")}: ${p.name}`);
    location.hash = "#documents";
  } catch (err) { toast(err.message); } finally { $("#npCreate").disabled = false; }
});

// keys on the start screen: N new project, / search, arrows through the list, Enter opens
document.addEventListener("keydown", (e) => {
  if ($("#view-projects").hidden || e.ctrlKey || e.metaKey || e.altKey || document.querySelector("dialog[open]")) return;
  const rows = [...document.querySelectorAll("#projList .popen")], i = rows.indexOf(document.activeElement);
  if (e.target.id === "projQ") {
    if (e.key === "ArrowDown" && rows.length) { e.preventDefault(); rows[0].focus(); }
    return;
  }
  if (e.target.matches?.("input, textarea, select") || menuFor) return;
  if (e.key.toLowerCase() === "n") { e.preventDefault(); newProject(); }
  else if (e.key === "/") { e.preventDefault(); $("#projQ").focus(); }
  else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    e.preventDefault();
    const next = i < 0 ? 0 : i + (e.key === "ArrowDown" ? 1 : -1);
    if (next < 0) $("#projQ").focus(); else rows[Math.min(next, rows.length - 1)]?.focus();
  }
});

// ---- inside a project: its DPR package, one row per document, filled by dropping files or row by row

const DOC_GROUPS = [["Schedules", ["schA", "schB", "schC", "schD", "tcsS"]], ["Drawings", ["tcsDWG", "ppDWG", "rfDWG", "kmz"]],
  ["Reports", ["mainRPT", "pavRPT", "trafRPT", "patsc"]], ["Spreadsheets", ["curveXL", "costXL"]], ["Other documents", null]];
const checksOf = (code) => slots.find((s) => s.code === code)?.checks || 0;

async function loadProjDocs() {
  const [r, run] = await Promise.all([slots.length ? null : api("/api/projects"), api("/api/run")]);
  if (r) { projects = r.projects; slots = r.slots; }
  const p = load.project, list = p.documents, added = list.filter((d) => d.exists).length;
  const busy = run.state === "running";
  const typesOf = (code) => (slots.find((s) => s.code === code)?.types || []).join(",");
  $("#projDocs").innerHTML = `<div class="cardhead"><h2>${t("DPR documents")}</h2><span class="muted small">${added} / ${list.length} ${t("added")}</span></div>
    <div class="pkgbar" aria-hidden="true">${list.map((d) => `<i class="${d.exists ? "has" : ""}" title="${esc(d.name.split(" - ")[0])}"></i>`).join("")}</div>
    ${p.builtin ? `<p class="note">${t("The sample DPR's documents are fixed. Create a project to add your own.")}</p>`
      : busy ? `<p class="note">${t("The review is running; add documents when it has finished.")}</p>`
      : `<label class="dropzone" id="dropZone"><input type="file" id="dropFiles" multiple accept=".pdf,.xlsx,.xlsm,.kmz,.pptx,.zip" hidden>
        <b>${t("Drop the DPR files here")}</b><span class="muted">${t("or click to choose them. Each file is matched to its document by its name; check the match below.")} ${t("A ZIP of the whole package works too.")}</span></label>`}
    <div id="unsorted"></div>
    ${DOC_GROUPS.map(([g, codes]) => [g, codes ? codes.map((c) => list.find((d) => d.code === c)).filter(Boolean) : list.filter((d) => !DOC_GROUPS.some(([, c]) => c?.includes(d.code)))])
      .filter(([, ds]) => ds.length).map(([g, ds]) => `<h3 class="sgroup">${t(g)} <span class="muted num">${ds.filter((d) => d.exists).length}/${ds.length}</span></h3>
    <ol class="slots">${ds.map((d) => `<li class="${d.exists ? "has" : ""}" data-code="${d.code}">
      <span class="sdot" aria-hidden="true"></span>
      <div class="sname"><b>${esc(d.name.split(" - ")[0])}</b>${d.name.includes(" - ") ? `<span class="muted small">${esc(d.name.split(" - ").slice(1).join(" - "))}</span>` : ""}</div>
      <div class="sfile small">${d.exists ? `<span class="mono" data-no-t title="${esc(d.file)}">${esc(d.file)}</span> <span class="muted num">${d.size_mb < 0.1 ? "< 0.1" : d.size_mb} MB</span>`
        : `<span class="muted">${t("Not added")}</span>${checksOf(d.code) ? `<span class="needs">${checksOf(d.code)} ${t(checksOf(d.code) === 1 ? "check needs it" : "checks need it")}</span>` : ""}`}<span class="sprog" hidden><i></i></span></div>
      <div class="sbtns">${p.builtin || busy ? "" : `<label class="btn small-btn">${t(d.exists ? "Replace" : "Choose file")}
          <input type="file" hidden accept="${typesOf(d.code)}" data-slot="${d.code}"></label>
        ${d.exists ? `<button type="button" class="btn small-btn ghost" data-remove="${d.code}">${t("Remove")}</button>` : ""}`}</div>
    </li>`).join("")}</ol>`).join("")}
    <div class="projrun">
      <p class="muted small">${added < list.length ? t("Checks that need a missing document are reported as unable to validate, never as passed.") : t("Every document of the package is here.")}</p>
      ${p.builtin ? "" : `<button type="button" class="btn primary" id="projRun" ${added && !busy ? "" : "disabled"}>${t(p.findings_updated ? "Run the review again" : "Run the review")}</button>`}
    </div>`;
}

function uploadFile(code, file, onProgress) {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest(), fd = new FormData();
    fd.append("file", file);
    x.open("POST", `/api/project/files?code=${encodeURIComponent(code)}`);
    x.setRequestHeader("X-Project", PID);
    x.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    x.onload = () => {
      let body = {}; try { body = JSON.parse(x.responseText); } catch { /* not JSON */ }
      if (body.detail === "project_changed") { projectChanged(); reject(new Error(t("Another project was opened in another tab"))); return; }
      x.status < 300 ? resolve(body) : reject(new Error(body.detail || `${x.status}`));
    };
    x.onerror = () => reject(new Error(t("The connection to the server was lost")));
    x.send(fd);
  });
}

async function addFiles(pairs) {  // [[code, File]], one at a time so the progress is readable
  for (const [code, file] of pairs) {
    const row = document.querySelector(`.slots li[data-code="${code}"]`), bar = row?.querySelector(".sprog");
    if (bar) { bar.hidden = false; row.classList.add("busy"); }
    try {
      await uploadFile(code, file, (f) => bar && (bar.firstElementChild.style.width = `${Math.round(f * 100)}%`));
    } catch (e) { toast(`${file.name}: ${e.message}`); break; }
  }
  await load(); loadProjDocs();
}

// a ZIP of the whole package: the server unpacks it and places each file by its name
function uploadPackage(file) {
  const zone = $("#dropZone"), note = document.createElement("div");
  note.className = "sprog"; note.innerHTML = "<i></i>"; zone?.after(note);
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest(), fd = new FormData();
    fd.append("file", file);
    x.open("POST", "/api/project/package");
    x.setRequestHeader("X-Project", PID);
    x.upload.onprogress = (e) => e.lengthComputable && (note.firstElementChild.style.width = `${Math.round((100 * e.loaded) / e.total)}%`);
    x.onload = () => {
      note.remove();
      let body = {}; try { body = JSON.parse(x.responseText); } catch { /* not JSON */ }
      if (body.detail === "project_changed") { projectChanged(); reject(new Error(t("Another project was opened in another tab"))); return; }
      x.status < 300 ? resolve(body) : reject(new Error(body.detail || `${x.status}`));
    };
    x.onerror = () => { note.remove(); reject(new Error(t("The connection to the server was lost"))); };
    x.send(fd);
  });
}
async function addPackage(file) {
  try {
    const r = await uploadPackage(file);
    toast(`${file.name}: ${r.added.length} ${t("documents added")}${r.unmatched.length ? `, ${r.unmatched.length} ${t("files not recognised")}` : ""}`);
    await load(); loadProjDocs();
    if (r.unmatched.length) $("#unsorted").innerHTML = `<div class="matchbox"><h3>${t("Not recognised in the ZIP")}</h3>
      <p class="small">${t("Add these one by one with Choose file, if they belong to the package:")}</p>
      <ul class="small mono" data-no-t>${r.unmatched.slice(0, 40).map((n) => `<li>${esc(n)}</li>`).join("")}</ul>
      <div class="row-btns"><button type="button" class="btn" onclick="this.closest('.matchbox').remove()">${t("Close")}</button></div></div>`;
  } catch (e) { toast(`${file.name}: ${e.message}`); }
}

function sortDropped(files) {
  const zips = files.filter((f) => f.name.toLowerCase().endsWith(".zip"));
  if (zips.length) { (async () => { for (const z of zips) await addPackage(z); })(); files = files.filter((f) => !zips.includes(f)); if (!files.length) return; }
  const have = new Set(load.project.documents.filter((d) => d.exists).map((d) => d.code)), taken = new Set();
  const sorted = [], unsure = [];
  for (const f of files) {
    const code = guess(f.name, taken);
    if (code) { taken.add(code); sorted.push([code, f, have.has(code)]); } else unsure.push(f);
  }
  if (!unsure.length && !sorted.some(([, , rep]) => rep)) return addFiles(sorted.map(([c, f]) => [c, f]));
  // a file not recognised, or one that replaces a document added before: show the matches first
  const opts = (sel, name) => `<option value="">${t("Do not add")}</option>` + slots.filter((s) => typeOk(s.code, name))
    .map((s) => `<option value="${s.code}" ${s.code === sel ? "selected" : ""}>${esc(t(s.name.split(" - ")[0]))}</option>`).join("");
  const rows = [...sorted.map(([c, f, rep]) => [f, c, rep]), ...unsure.map((f) => [f, "", false])];
  $("#unsorted").innerHTML = `<div class="matchbox"><h3>${t("Check the matches")}</h3>
    <table class="grid">${rows.map(([f, c, rep], i) => `<tr><td class="mono small" data-no-t>${esc(f.name)}</td>
      <td><select data-i="${i}" aria-label="${esc(f.name)}">${opts(c, f.name)}</select>${rep ? ` <span class="small warn">${t("replaces the file added before")}</span>` : ""}</td></tr>`).join("")}</table>
    <div class="row-btns"><button type="button" class="btn primary" id="matchOk">${t("Add these files")}</button><button type="button" class="btn" id="matchNo">${t("Cancel")}</button></div></div>`;
  $("#matchNo").onclick = () => { $("#unsorted").innerHTML = ""; };
  $("#matchOk").onclick = () => {
    const pick = [...$("#unsorted").querySelectorAll("select")].map((s) => [s.value, rows[+s.dataset.i][0]]).filter(([c]) => c);
    const codes = pick.map(([c]) => c);
    if (new Set(codes).size !== codes.length) { toast(t("Two files are matched to the same document")); return; }
    $("#unsorted").innerHTML = "";
    addFiles(pick);
  };
}

const docsView = $("#view-documents");
docsView.addEventListener("click", async (e) => {
  const rm = e.target.closest("[data-remove]");
  if (rm) {
    const d = load.project.documents.find((x) => x.code === rm.dataset.remove);
    if (!confirm(`${t("Remove this file from the project?")}\n${d.file}`)) return;
    await api(`/api/project/files/${encodeURIComponent(d.code)}`, { method: "DELETE" });
    await load(); loadProjDocs();
    return;
  }
  if (e.target.closest("#projRun")) {
    await api("/api/run", { method: "POST" });
    location.hash = "#run";
  }
});
docsView.addEventListener("change", (e) => {
  if (e.target.dataset.slot && e.target.files[0]) addFiles([[e.target.dataset.slot, e.target.files[0]]]);
  if (e.target.id === "dropFiles" && e.target.files.length) sortDropped([...e.target.files]);
});
for (const ev of ["dragenter", "dragover"]) docsView.addEventListener(ev, (e) => {
  const z = e.target.closest?.("#dropZone"); if (!z) return; e.preventDefault(); z.classList.add("over");
});
docsView.addEventListener("dragleave", (e) => e.target.closest?.("#dropZone")?.classList.remove("over"));
docsView.addEventListener("drop", (e) => {
  const z = e.target.closest?.("#dropZone"); if (!z) return;
  e.preventDefault(); z.classList.remove("over");
  if (e.dataTransfer.files.length) sortDropped([...e.dataTransfer.files]);
});

load().then(route).then(() => {  // the overview guide opens by itself once; ?guide in the address opens this page's guide (for training links)
  markGuide();
  const asked = new URLSearchParams(location.search).has("guide");
  if (asked || (["overview", "projects"].includes(viewNow()) && !localStorage.getItem(`ms-guide-${viewNow()}`))) setTimeout(() => openTour(), 600);
}).catch((e) => { $("#detail").innerHTML = `<p class="empty">Could not load findings: ${esc(e.message)}</p>`; });

// ---------------------------------------------------------------- AI view

function agreement() {
  const pairs = all.filter((f) => f.ai && ["true", "false"].includes(f.verdict) && f.ai.opinion !== "needs_engineer");
  const agree = pairs.filter((f) => (f.ai.opinion === "likely_true") === (f.verdict === "true")).length;
  const caughtFalse = all.filter((f) => f.verdict === "false" && f.ai?.opinion === "likely_false").length;
  const falses = all.filter((f) => f.verdict === "false" && f.ai).length;
  return { n: pairs.length, agree, caughtFalse, falses };
}

async function loadAI() {
  const [st, sum] = await Promise.all([api("/api/ai/status"), api("/api/ai/summary")]);
  const pr = st.progress || {}, running = st.run.state === "running";
  const counts = Object.keys(AI_TXT).map((k) => `${AI_TXT[k]}: <b>${all.filter((f) => f.ai?.opinion === k).length}</b>`).join(" · ");
  const ag = agreement();
  $("#aiStatus").innerHTML = `
    <p>Engine: <b>${esc(st.engine)}</b> ${st.available ? "" : '<span class="no">(not available)</span>'}</p>
    <p>${st.opinions} of ${all.length} findings have an AI opinion · ${counts}</p>
    ${ag.n ? `<p>Agreement with your verdicts: <b>${Math.round((100 * ag.agree) / ag.n)}%</b> (${ag.agree} of ${ag.n} reviewed true/false findings)` +
      (ag.falses ? ` · AI flagged <b>${ag.caughtFalse} of ${ag.falses}</b> findings you marked False` : "") + `</p>` : ""}
    ${running ? `<p>Running… ${pr.done ?? 0} / ${pr.total ?? "?"} done${pr.failed ? `, ${pr.failed} failed` : ""}</p>` : ""}
    ${st.run.state === "failed" ? `<p class="no">Failed: ${esc(st.run.error)}</p>` : ""}`;
  $("#aiRunBtn").disabled = $("#aiSumBtn").disabled = running || !st.available;
  showKeyState(st);
  if (running) setTimeout(() => { load(); loadAI(); }, 4000);
  const ids = (xs) => xs.map((i) => `<a href="#review" class="fid" data-id="${i}">${i}</a>`).join(" ");
  $("#aiSummary").innerHTML = !sum.headline ? `<p class="muted">No summary yet.</p>` : `
    <h2>${esc(sum.headline)}</h2><p>${esc(sum.overview)}</p>
    <h2>Top risks</h2><ol>${sum.top_risks.map((r) => `<li>${esc(r.why)} <span class="ids">${ids(r.finding_ids)}</span></li>`).join("")}</ol>
    <h2>Themes (root causes)</h2>${sum.themes.map((t) => `<div class="theme"><b>${esc(t.theme)}</b> <span class="ids">${ids(t.finding_ids)}</span>
      <p>${esc(t.root_cause)}</p><p class="muted"><b>Ask the consultant:</b> ${esc(t.ask_consultant)}</p></div>`).join("")}
    <p class="muted small">Written by ${esc(sum.model)} on ${esc(sum.made)} from the findings and AI opinions only.
      ${sum.guard?.unverified_numbers?.length ? `Numbers not found in the input: ${esc(sum.guard.unverified_numbers.join(", "))}.` : "Every number traced to the input."}</p>`;
}
$("#aiSummary").addEventListener("click", (e) => { const a = e.target.closest("a.fid"); if (a) { selId = a.dataset.id; setTimeout(() => select(a.dataset.id), 0); } });
async function startAI(summaryOnly) {
  try { await api(`/api/ai/run?summary_only=${summaryOnly}`, { method: "POST" }); toast("AI review started"); loadAI(); }
  catch (e) { toast(e.message); }
}
// the Gemini key: pasted here, kept on this computer by the server, never sent back to the page
function showKeyState(st) {
  const src = st.key_source;
  $("#aiKeyState").innerHTML = src === "environment" ? `<span class="ok">${t("Key found in the GEMINI_API_KEY environment variable.")}</span>`
    : src === "env_file" ? `<span class="ok">${t("Key found in the .env file in the app folder.")}</span>`
    : src === "saved" ? `<span class="ok">${t("Key saved on this computer.")}</span> ${st.available ? "" : esc(st.engine)}`
    : `<span class="muted">${t("No key yet: the AI pages and Ask work offline without it.")}</span>`;
  $("#aiKeyRemove").hidden = src !== "saved";
}
$("#aiKeyForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const key = $("#aiKeyInput").value.trim(); if (!key) return $("#aiKeyInput").focus();
  const btn = $("#aiKeySave"), state = $("#aiKeyState");
  btn.disabled = true; state.innerHTML = `<span class="muted">${t("Checking the key with Google…")}</span>`;
  try {
    const r = await api("/api/ai/key", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key }) });
    $("#aiKeyInput").value = "";
    toast(r.checked ? t("Google accepted the key: saved") : `${t("Key saved, not checked")}: ${r.note}`);
    await loadAI();
  } catch (err) { state.innerHTML = `<span class="no">${esc(err.message)}</span>`; }
  finally { btn.disabled = false; }
});
$("#aiKeyRemove").addEventListener("click", async () => {
  try { await api("/api/ai/key", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key: "" }) }); toast(t("Gemini key removed")); loadAI(); }
  catch (err) { toast(err.message); }
});
$("#aiRunBtn").addEventListener("click", () => startAI(false));
$("#aiSumBtn").addEventListener("click", () => startAI(true));

// ---------------------------------------------------------------- letter preview

async function loadLetter() {
  const scope = $("#letterAll").checked ? "all" : "true";
  $("#letterDocx").href = `/api/letter.docx?scope=${scope}`;
  $("#memoDocx").href = `/api/memo.docx?scope=${scope}`;
  const c = await api(`/api/letter?scope=${scope}`);
  $("#letterOut").innerHTML = `<h2>${esc(c.title)}</h2><p class="muted">Date: ${esc(c.date)}</p><p>${esc(c.intro)}</p>` +
    (c.count ? c.groups.map((g) => `<h3>${g.severity} observations (${g.items.length})</h3><ol start="${g.items[0].no}">` +
      g.items.map((it) => `<li><b>${esc(it.title)}.</b> ${esc(it.text)}
        ${it.wording === "AI" ? '<span class="ai-tag likely_false">AI</span>' : ""}
        <a href="#review" class="fid" data-id="${it.finding_id}">${it.finding_id}</a>
        <div class="muted small">Reference: ${esc(it.reference)}. Action: ${esc(it.action)}</div></li>`).join("") + "</ol>").join("")
      : `<div class="empty-state"><b>${t("No confirmed observations yet.")}</b> ${t("Confirm observations on the Findings page, or include the undecided ones.")}
          <div class="row-btns"><a class="btn primary" href="#review">${t("Open the findings")}</a><button type="button" class="btn" id="letterIncl">${t("Include undecided observations")}</button></div></div>`) +
    `<p>Reviewing officer</p>`;
  $("#letterIncl")?.addEventListener("click", () => { $("#letterAll").checked = true; loadLetter(); });
  const bySev = Object.fromEntries((c.groups || []).map((g) => [g.severity, g.items.length]));
  const critOpen = all.filter((f) => f.severity === "Critical" && (!f.verdict || f.verdict === "unsure")).length;
  const decided = all.filter((f) => f.verdict).length, name = $("#reviewer").value.trim();
  $("#letterSum").innerHTML = `<h2>${t("In this letter")}</h2>` +
    (c.count ? SEV.filter((s) => bySev[s]).map((s) => `<div class="sevrow">${mark(s)}<span>${t(s)}</span><b>${bySev[s]}</b></div>`).join("")
      : `<p class="muted small">${t("Nothing yet")}</p>`) +
    `<h2>${t("Before sending")}</h2><ul class="checklist">
      <li class="${critOpen ? "" : "done"}">${critOpen ? `${critOpen} ${t("Critical still to decide")}` : t("Every Critical decided")}</li>
      <li class="${all.length && decided === all.length ? "done" : ""}">${decided} / ${all.length} ${t("decided")}</li>
      <li class="${name ? "done" : ""}">${name ? `<span data-no-t>${esc(name)}</span>` : `<a href="#" class="openwho">${t("Enter your name")}</a>`}</li></ul>`;
  $("#letterSum .openwho")?.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); window.scrollTo(0, 0); setWho(true); });
}
$("#letterAll").addEventListener("change", loadLetter);
$("#letterOut").addEventListener("click", (e) => { const a = e.target.closest("a.fid"); if (a) { selId = a.dataset.id; setTimeout(() => select(a.dataset.id), 0); } });

// ---------------------------------------------------------------- ask the DPR

const chatHistory = [];
function mdLite(t) {  // bold, bullets, finding links – enough for the assistant's short answers
  return esc(t).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/(^|[^*])\*([^*\n]+?)\*/g, "$1<i>$2</i>")
    .replace(/\b(F\d{3})\b/g, '<a href="#review" class="fid" data-id="$1">$1</a>')
    .split(/\n/).map((l) => /^\s*[*-] /.test(l) ? `<li>${l.replace(/^\s*[*-] /, "")}</li>` : l ? `<p>${l}</p>` : "").join("");
}
function chatAdd(role, html) {
  const d = document.createElement("div"); d.className = `msg ${role}`; d.innerHTML = html;
  $("#chatLog").appendChild(d); d.scrollIntoView({ block: "end" }); return d;
}
async function askDPR(q) {
  if (!q.trim()) return;
  chatAdd("user", esc(q)); $("#chatQ").value = ""; $("#chatSuggest").hidden = true;
  const wait = chatAdd("bot", '<span class="muted">Looking it up…</span>');
  try {
    const r = await api("/api/chat", { method: "POST", headers: { "Content-Type": "application/json" },
                                      body: JSON.stringify({ question: q, history: chatHistory }) });
    const used = r.tools.length ? `<div class="muted small">Looked up: ${r.tools.map((t) => esc(t.name + "(" +
      Object.values(t.args).filter((v) => v !== "").join(", ") + ")")).join(" · ")}${r.model ? " · " + esc(r.model) : ""}</div>` : "";
    wait.innerHTML = mdLite(r.answer) + used;
    chatHistory.push({ role: "user", text: q }, { role: "model", text: r.answer });
  } catch (e) { wait.innerHTML = `<span class="no">${esc(e.message)}</span>`; }
}
$("#chatForm").addEventListener("submit", (e) => { e.preventDefault(); askDPR($("#chatQ").value); });
$("#chatSuggest").addEventListener("click", (e) => { const b = e.target.closest("button[data-q]"); if (b) askDPR(b.dataset.q); });
$("#chatLog").addEventListener("click", (e) => { const a = e.target.closest("a.fid"); if (a) { selId = a.dataset.id; setTimeout(() => select(a.dataset.id), 0); } });

// ---------------------------------------------------------------- compliance statement

const STATUS_TXT = { verified: ["Fix verified", "ok"], not_verified: ["Fix NOT verified", "no"], justified: ["Justification accepted", "ok"],
  not_justified: ["Justification rejected", "no"], needs_engineer: ["Needs engineer", "muted"], open: ["Still open", "no"],
  unmatched: ["Not matched", "muted"] };
function renderCompliance(r) {
  if (!r || !r.replies) { $("#stmtOut").innerHTML = ""; return; }
  const counts = Object.entries(r.counts).map(([k, n]) => `${STATUS_TXT[k]?.[0] ?? k}: <b>${n}</b>`).join(" · ");
  $("#stmtOut").innerHTML = `<p>Checked ${esc(r.checked)} against the ${esc(r.against)} · ${counts}</p>
    <table class="grid"><tr><th>Obs.</th><th>Consultant says</th><th>Result</th><th>Why</th></tr>
    ${r.replies.map((x) => `<tr><td><a href="#review" class="fid" data-id="${esc(x.finding_id)}">${esc(x.finding_id)}</a>
      <div class="muted small">${esc(x.title)}</div></td><td><b>${esc(x.response)}</b> – ${esc(x.claim)}</td>
      <td class="${STATUS_TXT[x.status]?.[1] ?? ""}">${STATUS_TXT[x.status]?.[0] ?? esc(x.status)}</td><td>${esc(x.why)}</td></tr>`).join("")}</table>
    ${r.not_addressed.length ? `<h2>Critical and Major observations with no reply (${r.not_addressed.length})</h2><p>` +
      r.not_addressed.map((x) => `<a href="#review" class="fid" data-id="${x.finding_id}">${x.finding_id}</a>`).join(" ") + "</p>" : ""}`;
}
$("#stmtSample").addEventListener("click", async () => { $("#stmt").value = (await api("/api/compliance/sample")).text; });
$("#stmtBtn").addEventListener("click", async () => {
  $("#stmtBtn").disabled = true; $("#stmtBtn").textContent = "Checking…";
  try { renderCompliance(await api("/api/compliance", { method: "POST", headers: { "Content-Type": "application/json" },
                                                        body: JSON.stringify({ text: $("#stmt").value }) })); }
  catch (e) { toast(e.message); }
  $("#stmtBtn").disabled = false; $("#stmtBtn").textContent = "Check replies";
});
$("#stmtOut").addEventListener("click", (e) => { const a = e.target.closest("a.fid"); if (a) { selId = a.dataset.id; setTimeout(() => select(a.dataset.id), 0); } });

// ---------------------------------------------------------------- reviewer name and audit trail

// The name lives behind the profile button: initials once saved, a yellow dot while it is missing.
const who = $("#reviewer"), whoBtn = $("#whoBtn"), whoPop = $("#whoPop");
who.value = decodeURIComponent((document.cookie.match(/(?:^|; )reviewer=([^;]*)/) || [, ""])[1]);
let whoSaved = who.value.trim();
function showWho() {
  const n = who.value.trim();
  $("#whoInit").textContent = n.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => [...w][0]).join("").toUpperCase();
  whoBtn.classList.toggle("has-name", !!n);
  whoBtn.classList.toggle("new", !n);
  const label = n ? `${t("Reviewing officer")}: ${n}` : t("Enter your name");
  whoBtn.title = label; whoBtn.setAttribute("aria-label", label);
}
function saveWho() {
  const n = who.value.trim();
  if (n === whoSaved) return;
  whoSaved = n;
  document.cookie = `reviewer=${encodeURIComponent(n)}; path=/; max-age=31536000; SameSite=Lax`;
  showWho();
  toast(n ? `${t("Saved")}: ${n}` : t("Name removed"));
  if (!$("#view-letter").hidden) loadLetter();
}
function setWho(open) {
  whoPop.hidden = !open; whoBtn.setAttribute("aria-expanded", open);
  if (open) { who.focus(); who.select(); }
}
whoBtn.addEventListener("click", () => setWho(whoPop.hidden));
$("#whoSave").addEventListener("click", () => { saveWho(); setWho(false); whoBtn.focus(); });
who.addEventListener("change", saveWho);
who.addEventListener("keydown", (e) => {
  if (e.key === "Enter") { e.preventDefault(); saveWho(); setWho(false); whoBtn.focus(); }
  if (e.key === "Escape") { e.stopPropagation(); who.value = whoSaved; setWho(false); whoBtn.focus(); }
});
document.addEventListener("click", (e) => { if (!whoPop.hidden && !e.target.closest(".whowrap")) { saveWho(); setWho(false); } });
showWho();

async function loadAudit() {
  const chain = await api("/api/audit/verify");
  $("#chainStatus").innerHTML = chain.ok
    ? `<span class="pill PASS">CHAIN INTACT</span> <span class="muted small">${chain.rows} entries verified · head ${esc((chain.head || "").slice(0, 16))}</span>`
    : `<span class="pill FAIL">CHAIN BROKEN</span> <span class="small">entry #${chain.broken_at} was altered outside the app</span>`;
  const rows = await api("/api/audit");
  for (const r of rows) for (const k of ["old_value", "new_value"]) r[k] = r[k].replace(/ \| ?$/, "");  // older rows: "true | "
  $("#auditTable").innerHTML = `<tr><th>When</th><th>Who</th><th>Action</th><th>Finding</th><th>Before</th><th>After</th></tr>` +
    rows.map((r) => `<tr><td class="mono">${esc(r.at.replace("T", " "))}</td><td>${esc(r.reviewer)}</td><td>${esc(r.action)}</td>
      <td class="mono">${esc(r.target)}</td><td>${esc(r.old_value)}</td><td>${esc(r.new_value)}</td></tr>`).join("");
  const m = await api("/api/memory");
  $("#memoryTable").innerHTML = `<tr><th>Check</th><th>Reviewed</th><th>Confirmed</th><th>Rejected</th><th>Rejected %</th></tr>` +
    m.map((r) => `<tr><td class="mono">${esc(r.check_name)}</td><td>${r.reviewed}</td><td>${r.confirmed}</td>
      <td>${r.rejected}</td><td>${r.rejected_pct}%</td></tr>`).join("");
}

// ---------------------------------------------------------------- overview, coverage, clause library

const pct = (a, b) => (b ? Math.round((100 * a) / b) : 0);

function bars(rows, colourOf) {
  const max = Math.max(1, ...rows.map((r) => r[1]));
  return `<div class="bars">${rows.map(([k, v, label]) => `<div class="r"><span>${esc(k)}</span>
    <div class="t"><span style="width:${(100 * v) / max}%;background:${colourOf(k)}"></span></div><span class="n">${label ?? v}</span></div>`).join("")}</div>`;
}
function recon(fail, pass, unable) {  // the three outcomes always add up to the checks run
  const n = fail + pass + unable, seg = (v, c, t) => v ? `<span style="width:${(100 * v) / n}%;background:var(${c})" title="${t}"></span>` : "";
  return `<div class="recon" role="img" aria-label="${fail} raised, ${pass} passed, ${unable} unable to validate, of ${n} checks">
      ${seg(fail, "--crit", "raised")}${seg(pass, "--ok", "passed")}${seg(unable, "--unsure", "unable to validate")}</div>
    <div class="equation"><span class="t" style="--c:var(--crit)">${fail} ${t("raised")}</span><i>+</i><span class="t" style="--c:var(--ok)">${pass} ${t("passed")}</span>
      <i>+</i><span class="t" style="--c:var(--unsure)">${unable} ${t("unable")}</span><i>=</i><span>${n} ${t("checks")}</span></div>`;
}

async function loadOverview() {
  const o = await api("/api/overview");
  const g = $("#gate");
  g.className = `gate ${o.total ? (o.gate.blocked ? "blocked" : "clear") : ""}`;
  g.innerHTML = !o.total
    ? `<span class="sign">${t("No review yet")}</span><p>Put the DPR files in <code>data/</code> and press <a href="#run">Run review</a>.</p>`
    : o.gate.blocked
      ? `<span class="sign">${t("Approval blocked")}</span><p><b class="num">${o.gate.critical_open}</b> ${t("Critical observations not rejected")}</p>
         <a class="btn primary" href="#review" id="gateBtn">${t("Inspect the Critical observations")}</a>`
      : `<span class="sign">${t("No open Critical")}</span><p><b class="num">${o.severity.Major}</b> ${t("Major observations remain")}</p>`;
  $("#gateBtn")?.addEventListener("click", () => { onlySeverity("Critical"); setTimeout(apply, 0); });
  $("#kpis").innerHTML = SEV.map((s) => `<button type="button" data-sev="${s}">${mark(s, 24)}<span><b>${t(s)}</b></span>
    <span class="count">${o.severity[s] ?? 0}</span></button>`).join("");
  $("#kpis").onclick = (e) => { const c = e.target.closest("button[data-sev]"); if (!c) return; onlySeverity(c.dataset.sev); location.hash = "#review"; apply(); };
  $("#reviewMeter").innerHTML = `<span class="count">${o.reviewed}<span class="muted"> / ${o.total}</span></span>
    <span>${t("decided")} · ${o.confirmed} ${t("confirmed")} · ${o.rejected} ${t("rejected")}${o.confirmed + o.rejected ? ` · ${t("precision")} ${pct(o.confirmed, o.confirmed + o.rejected)}%` : ""}</span>`;
  renderOvStrip();
  const cv = o.coverage, ncheck = cv.FAIL + cv.PASS + cv["UNABLE TO VALIDATE"];
  $("#ovCoverage").innerHTML = ncheck ? recon(cv.FAIL, cv.PASS, cv["UNABLE TO VALIDATE"]) +
    `<p class="muted small">${o.documents.found} / ${o.documents.configured} ${t("documents")} · ${o.documents.pages.toLocaleString("en-IN")} ${t("pages")}</p>`
    : `<div class="empty-state">Run the review to see which checks ran.</div>`;
  const reg = (await api("/api/coverage")).register;
  $("#ovDocs").innerHTML = reg.length ? `<table class="grid"><tr><th>Document</th><th>Pages</th><th>Text</th><th>SHA-256</th></tr>` + reg.slice(0, 8).map((r) =>
    `<tr><td>${esc(r.name.split(" - ")[0])}<div class="muted small">${esc(r.file)}</div></td><td class="num">${r.pages ?? (r.sheets != null ? r.sheets + " sh" : "")}</td>
     <td>${!r.exists ? '<span class="pill FAIL">missing</span>' : r.digital_pct != null ? `<span class="pill ${r.digital_pct >= 80 ? "PASS" : "UNABLE"}">${r.digital_pct}%</span>` : ""}</td>
     <td class="mono">${esc((r.sha256 || "").slice(0, 10))}</td></tr>`).join("") + `</table>` : `<div class="empty-state">No intake register yet.</div>`;
  const dens = Object.entries(o.density || {});
  $("#ovDensity").innerHTML = dens.length ? `<p class="small" style="margin-top:0"><b class="num">${o.density_total}</b> ${t("overall")}</p>` +
    bars(dens.map(([fam, v]) => [fam, v, v.toFixed(2)]), () => "var(--board)") +
    "" : `<div class="empty-state">Needs the intake register (page counts).</div>`;
  renderNext();
}

// The officer's next move: undecided observations, most severe first (chainage order within a class).
const RANK = { Critical: 0, Major: 1, Minor: 2, Advisory: 3 };
function renderNext() {
  const open = all.filter((f) => !f.verdict || f.verdict === "unsure");
  const top = [...open].sort((a, b) => RANK[a.severity] - RANK[b.severity]).slice(0, 5);
  $("#ovNextCount").textContent = open.length ? `${open.length} ${t("undecided")}` : "";
  $("#ovNext").innerHTML = top.length
    ? top.map((f) => `<button type="button" data-id="${f.finding_id}">${plate(f)}<span class="ti">${mark(f.severity)}<span>${esc(f.title)}</span></span></button>`).join("")
    : all.length ? `<div class="empty-state"><b>${t("Every observation is decided.")}</b> <a href="#letter">${t("Download the review memorandum")}</a></div>` : "";
}
$("#ovNext").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-id]"); if (!b) return;
  clearFilters(); location.hash = "#review"; setTimeout(() => select(b.dataset.id), 0);
});

// how far the checks can be trusted: planted errors, clean controls and the officer's verdicts
async function loadAccuracy() {
  const a = await api("/api/accuracy"), pct = (x, n) => (n ? `${Math.round((100 * x) / n)}%` : "–");
  const meter = (x, n) => `<span class="ameter"><i style="width:${n ? (100 * x) / n : 0}%"></i></span>`;
  const o = a.officer, decided = o.confirmed + o.rejected;
  $("#accuracy").innerHTML = `<div class="cardhead"><h2>${t("How far the checks can be trusted")}</h2></div>
    <div class="arows">
      <div class="arow"><b class="num">${a.planted.caught} / ${a.planted.total}</b>${meter(a.planted.caught, a.planted.total)}
        <span><b>${t("Planted errors caught")}</b><span class="muted">${t("Known errors are put into a copy of the sample DPR's data one at a time; the checks must raise the expected finding.")}</span></span></div>
      <div class="arow"><b class="num">${a.controls.clean} / ${a.controls.total}</b>${meter(a.controls.clean, a.controls.total)}
        <span><b>${t("Harmless changes left alone")}</b><span class="muted">${t("Row order, the current edition cited, sides swapped, rounding: none may raise a finding.")} ${a.controls.false_flags} ${t("false flags")}.</span></span></div>
      <div class="arow"><b class="num">${pct(a.values.on_row, a.values.checked)}</b>${meter(a.values.on_row || 0, a.values.checked || 0)}
        <span><b>${t("Extracted numbers found on their PDF row")}</b><span class="muted">${a.values.on_row ?? "–"} / ${a.values.checked ?? "–"} ${t("values, looked up automatically")}</span></span></div>
      <div class="arow"><b class="num">${o.precision == null ? "–" : pct(o.confirmed, decided)}</b>${meter(o.confirmed, decided)}
        <span><b>${t("Precision by your verdicts")}</b><span class="muted">${decided ? `${o.confirmed} ${t("confirmed")}, ${o.rejected} ${t("rejected")} ${t("of")} ${o.total}` : t("Confirm or reject observations on the Findings page; precision is measured from your verdicts.")}</span></span></div>
    </div>
    <details class="adetail"><summary>${t("Every test case")}</summary><table class="grid">
      <tr><th>${t("Case")}</th><th>${t("Change made")}</th><th>${t("Result")}</th></tr>
      ${a.planted.cases.map((r) => `<tr><td>${esc(r.case)}</td><td class="small">${esc(r.planted)}</td><td><span class="pill ${r.caught === "yes" ? "PASS" : "FAIL"}">${r.caught === "yes" ? t("caught") : t("missed")}</span></td></tr>`).join("")}
      ${a.controls.cases.map((r) => `<tr><td>${esc(r.control)} <span class="muted small">(${t("control")})</span></td><td class="small">${esc(r.change)}</td><td><span class="pill ${r.false_flags === "0" ? "PASS" : "FAIL"}">${r.false_flags === "0" ? t("no false flag") : `${r.false_flags} ${t("false flags")}`}</span></td></tr>`).join("")}
    </table><p class="muted small">${t("Measured on the sample DPR (python tests/inject_errors.py). The cases are synthetic: they show the checks work, not how often real DPRs contain each error.")}</p></details>`;
}

async function loadCoverage() {
  loadAccuracy().catch(() => {});
  const c = await api("/api/coverage"), checks = c.checks;
  const n = (o) => checks.filter((x) => x.outcome === o).length;
  $("#covKpis").innerHTML = checks.length ? recon(n("FAIL"), n("PASS"), n("UNABLE TO VALIDATE")) : `<p class="muted">Run the review to see which checks ran.</p>`;
  const ORDER = { FAIL: 0, "UNABLE TO VALIDATE": 1, PASS: 2 };
  $("#covTable").innerHTML = checks.length ? `<tr><th>Outcome</th><th>What it verifies</th><th>Documents</th><th>Findings</th><th>Note</th></tr>` +
    [...checks].sort((a, b) => ORDER[a.outcome] - ORDER[b.outcome]).map((x) => `<tr><td><span class="pill ${x.outcome.split(" ")[0]}">${x.outcome}</span></td>
      <td>${esc(x.scope)}<div class="mono muted small">${esc(x.check.replace("check_", ""))}</div></td>
      <td class="small">${x.documents.map((d) => `<span title="${esc(docName(d))}">${esc(DOC_SHORT[d] || d)}</span>`).join(", ")}</td>
      <td class="num">${x.findings || ""}</td><td class="muted small">${esc(x.reason)}</td></tr>`).join("")
    : `<tr><td class="muted">Run the review to see which checks ran.</td></tr>`;
  $("#unmappedTable").innerHTML = c.unmapped_tables.length ? `<tr><th>Document</th><th>Section</th><th>Title</th><th>Pages</th><th>Rows</th></tr>` +
    c.unmapped_tables.map((t) => `<tr><td class="mono">${esc(t.doc)}</td><td class="mono">${esc(t.section)}</td><td>${esc(t.section_title || t.table_title)}</td>
      <td class="mono">${esc(t.pages)}</td><td class="mono">${esc(t.rows)}</td></tr>`).join("") : `<tr><td class="muted">None – every table found is read by a rule.</td></tr>`;
}

async function loadRules() {
  const c = await api("/api/clauses"), L = c.limits;
  $("#rulesHead").innerHTML = `<p>Governing manual applied: <b>${esc(c.manual)}-${esc(c.edition)}</b> · clause library <span class="mono">${esc(c.version)}</span>
    · verification: <span class="pill ${L.verified === "text" ? "PASS" : "UNABLE"}">${esc(L.verified || "")}</span></p><p class="muted small">${esc(L.source_note || "")}</p>`;
  const lim = [["Design speed (ruling / minimum)", `${L.design_speed?.ruling_kmph} / ${L.design_speed?.minimum_kmph} km/h`, L.design_speed?.clause],
    ["Horizontal radius (desirable / absolute)", `${L.horizontal_radius?.desirable_min_m} / ${L.horizontal_radius?.absolute_min_m} m`, L.horizontal_radius?.clause],
    ["Superelevation max (below / above desirable R)", `${L.superelevation?.max_below_desirable_pct} / ${L.superelevation?.max_above_desirable_pct} %`, L.superelevation?.clause],
    ["Gradient (ruling / limiting)", `${L.gradient?.ruling_pct} / ${L.gradient?.limiting_pct} %`, L.gradient?.clause],
    ["Vertical clearance, vehicular underpass", `${L.vertical_clearance?.min_m} m`, L.vertical_clearance?.clause]];
  $("#limitsTable").innerHTML = `<tr><th>Parameter</th><th>Limit</th><th>Clause</th></tr>` +
    lim.map(([a, b, cl]) => `<tr><td>${esc(a)}</td><td class="mono">${esc(b)}</td><td class="small">${esc(cl)}</td></tr>`).join("");
  $("#editionsTable").innerHTML = `<tr><th>Code</th><th>Edition</th><th>Status</th><th>Replaced by</th></tr>` +
    c.catalogue.map((r) => `<tr><td class="mono">${esc(r.code)}</td><td class="mono">${esc(r.edition)}</td>
      <td><span class="pill ${r.status === "current" ? "cur" : "old"}">${esc(r.status)}</span></td><td class="mono small">${esc(r.superseded_by)}</td></tr>`).join("");
}

async function loadRegister() {
  const reg = (await api("/api/coverage")).register;
  $("#regWrap").hidden = !reg.length;  // written by the run: until then the package above is all there is
  if (!reg.length) return;
  $("#docTable").innerHTML = `<tr><th>Code</th><th>Document</th><th>File</th><th>Pages / sheets</th><th>Machine-readable</th><th>SHA-256</th></tr>` +
    reg.map((r) => `<tr><td class="mono">${r.code}</td><td>${esc(r.name)}</td><td>${esc(r.file)}</td>
      <td class="mono">${r.pages ?? (r.sheets != null ? r.sheets + " sheets" : "")}</td>
      <td>${!r.exists ? '<span class="pill FAIL">MISSING</span>' : r.digital_pct != null ? `<span class="pill ${r.digital_pct >= 80 ? "PASS" : "UNABLE"}">${r.digital_pct}% text pages</span>` +
        (r.pages_without_text?.length ? `<div class="muted small">no text: p. ${r.pages_without_text.slice(0, 12).join(", ")}${r.pages_without_text.length > 12 ? "…" : ""}</div>` : "") +
        (r.ocr_pages?.length ? `<div class="small">${t("read by OCR")}: ${r.ocr_pages.map((o) => `p. ${o.page} (${Math.round(o.confidence * 100)}%)`).join(", ")}</div>` : "") : ""}</td>
      <td class="mono small" title="${esc(r.sha256 || "")}">${esc((r.sha256 || "").slice(0, 16))}</td></tr>`).join("");
}

// ---------------------------------------------------------------- guide (the i button)
// Explanations live here, not on the pages: each view has its own short guide, shown step by step with the part of the
// page it talks about lit up. The overview guide opens by itself the very first time; after that, i (or ?) opens it.
const TOUR = {
  projects: [
    ["#newProjBtn", "New project", "One project for each DPR: give it a name and its NH number, then add its files.", "नया प्रोजेक्ट", "हर DPR का एक प्रोजेक्ट: नाम और NH नंबर लिखें, फिर उसकी फ़ाइलें जोड़ें।"],
    [".howto", "How a review goes", "The four steps from a new DPR to the memorandum. N makes a new project; arrow keys and Enter open one.", "जाँच कैसे होती है", "नई DPR से जाँच नोट तक चार कदम। N से नया प्रोजेक्ट; तीर और Enter से खोलें।"],
    ["#projList", "Recent projects", "The one opened last comes first. Click a project to open it; the Projects button at the top brings you back here.", "हाल के प्रोजेक्ट", "आख़िरी खोला गया सबसे ऊपर। खोलने के लिए प्रोजेक्ट पर क्लिक करें; ऊपर 'प्रोजेक्ट' बटन से यहाँ वापस आएँ।"],
  ],
  overview: [
    ["#boardGate", "Approval sign", "Counts the Critical observations you have not rejected. While any remain, the DPR is not ready for approval: the consultant must rectify them.", "मंज़ूरी", "कितनी गंभीर कमियाँ अभी बाकी हैं। जब तक ये बाकी हैं, DPR मंज़ूर नहीं हो सकती: सलाहकार को इन्हें ठीक करना होगा।"],
    ["#ovStrip", "The road", "Each observation sits at its design chainage, drawn as its road sign: red disc Critical, triangle Major, amber plate Minor, blue square Advisory. A number beside a mark means several at one spot. Click a mark to open it.", "सड़क", "हर कमी सड़क पर अपनी चेनेज पर दिखती है: लाल गोला गंभीर, तिकोना बड़ी, पीली पट्टी छोटी, नीला डिब्बा सुझाव। निशान के पास गिनती का मतलब है एक जगह कई कमियाँ। खोलने के लिए निशान पर क्लिक करें।"],
    ["#kpis", "By severity", "Click a class to review only those observations.", "कितनी गंभीर", "सिर्फ़ उसी तरह की कमियाँ देखने के लिए उस पर क्लिक करें।"],
    ["#ovCoverage", "Check coverage", "Raised + passed + unable always adds up to the checks run. Unable means a document was missing or unreadable; it is never counted as passed.", "क्या जाँचा गया", "कमी मिली + ठीक + जाँच नहीं हो पाई = कुल जाँचें। 'जाँच नहीं हो पाई' का मतलब है फ़ाइल नहीं मिली या पढ़ी नहीं जा सकी; इसे कभी ठीक नहीं गिना जाता।"],
    ["#ovNext", "Start with these", "The observations not yet decided, most severe first. Click one to open it.", "पहले ये देखें", "जिन कमियों पर अभी फ़ैसला नहीं हुआ, सबसे गंभीर पहले। खोलने के लिए किसी पर क्लिक करें।"],
    ["#ovDocs", "DPR package", "Every file reviewed, with its pages, how much is readable text, and its SHA-256 fingerprint, which is recorded in the audit trail.", "DPR फ़ाइलें", "जाँची गई हर फ़ाइल: कितने पेज, कितना पढ़ा जा सका, और उसकी पहचान (SHA-256), जो रिकॉर्ड में दर्ज होती है।"],
    ["#ovDensity", "Deficiency density", "Observations per 100 pages, by family: an objective, repeatable input for rating the DPR consultant.", "हर 100 पेज पर कमियाँ", "हर 100 पेज पर कितनी कमियाँ, प्रकार के हिसाब से: सलाहकार के काम को आँकने का सीधा पैमाना।"],
    ["#whoBtn", "Your name", "Click here and type your name once. It is saved with every verdict in the audit trail; your initials show here after that.", "आपका नाम", "यहाँ क्लिक करके एक बार अपना नाम लिखें। यह आपके हर फ़ैसले के साथ रिकॉर्ड में दर्ज होता है; फिर यहाँ आपके नाम के अक्षर दिखेंगे।"],
    ["#infoBtn", "This guide", "Every page has its own guide: press i or ? any time. Next to it: Hindi labels and the light or dark theme.", "यह गाइड", "हर पेज की अपनी गाइड है: कभी भी i या ? दबाएँ। इसके पास: हिंदी/English और हल्का/गहरा रंग।"],
  ],
  review: [
    ["#strip", "The road", "The open observation is pinned at its chainage. Rejected ones fade; confirmed ones get a green ring.", "सड़क", "खुली कमी अपनी चेनेज पर दिखती है। गलत मानी गई कमियाँ फीकी हो जाती हैं; सही मानी गई पर हरा घेरा आता है।"],
    [".filters", "Filters", "Switch severities on or off, search by chainage, structure or clause, or filter by document and verdict. With a filter on, you can mark the whole list at once.", "छाँटें", "गंभीरता चालू/बंद करें, चेनेज, पुल-पुलिया या नियम से खोजें, या फ़ाइल और फ़ैसले से छाँटें। छाँटने के बाद पूरी सूची पर एक साथ फ़ैसला दे सकते हैं।"],
    ["#items", "Worklist", "Sorted by chainage. The stone shows the km; an observation without a chainage shows its document instead. J and K move down and up.", "काम की सूची", "चेनेज के क्रम में। पत्थर पर किमी लिखा है; जिस कमी की चेनेज नहीं, उस पर फ़ाइल का नाम है। J और K से नीचे-ऊपर जाएँ।"],
    ["#detail .req", "Requirement", "The clause this observation is checked against, and what the consultant should do.", "नियम क्या कहता है", "किस नियम से यह कमी जाँची गई, और सलाहकार को क्या करना है।"],
    ["#detail .evidence", "Evidence", "The exact place in the DPR, cut from the page; click it to see the whole page. For spreadsheets the value read is shown, with the cited figure highlighted.", "सबूत", "DPR में ठीक वह जगह, पेज से काटकर; पूरा पेज देखने के लिए क्लिक करें। Excel के लिए पढ़ा गया मान दिखता है, अंक पीले रंग में।"],
    ["#detail .verdict", "Your decision", "Confirm (T), Reject (F) or Unsure (U); the list then moves to the next one. Made a mistake? Press Undo in the message, or Z. The machine never decides.", "आपका फ़ैसला", "सही है (T), गलत है (F) या पक्का नहीं (U); फिर सूची अगली कमी पर चली जाती है। गलती हुई? 'वापस लें' या Z दबाएँ। फ़ैसला हमेशा अधिकारी का है।"],
    ["#remarks", "Remarks", "Write why, especially when you reject. Saved with the verdict when you leave the box.", "टिप्पणी", "वजह लिखें, खासकर 'गलत है' चुनते समय। बॉक्स से बाहर क्लिक करते ही फ़ैसले के साथ सहेज ली जाती है।"],
    ["#detail .aibox", "AI second opinion", "A language model's advice on this observation. It never adds findings, and your verdict always decides.", "AI की राय", "इस कमी पर AI की सलाह। AI कभी नई कमी नहीं जोड़ता, और फ़ैसला हमेशा आपका है।"],
    ["#detail .machine", "Machine-generated", "Every observation is raised by a rule and is only a proposal until you decide.", "कंप्यूटर ने ढूँढी", "हर कमी एक नियम से निकली है और आपके फ़ैसले तक सिर्फ़ एक सुझाव है।"],
  ],
  coverage: [
    ["#covKpis", "Coverage", "What was checked, and what could not be. A check that cannot run is reported as unable, never as passed.", "क्या जाँचा", "क्या जाँचा गया, और क्या नहीं जाँचा जा सका। जो जाँच नहीं चल सकी, वह 'जाँच नहीं हो पाई' दिखती है, कभी ठीक नहीं।"],
    ["#covTable", "Every check", "Each check with its outcome, the documents it read and how many observations it raised. The note explains every unable.", "हर जाँच", "हर जाँच का नतीजा, उसने कौन सी फ़ाइलें पढ़ीं और कितनी कमियाँ मिलीं। 'जाँच नहीं हो पाई' की वजह भी लिखी है।"],
    ["#unmappedTable", "Tables no rule reads", "Tables found in the DPR that no rule reads yet, listed so nothing is dropped silently.", "बिना नियम की तालिकाएँ", "DPR की वे तालिकाएँ जिनकी जाँच का अभी कोई नियम नहीं है, ताकि कुछ भी चुपचाप न छूटे।"],
  ],
  rules: [
    ["#rulesHead", "Governing manual", "The code and edition every limit comes from. Codes are data in config/clauses.yaml: add a circular or a new edition there and re-run, no programming.", "लागू नियम पुस्तक", "हर सीमा किस IRC कोड और संस्करण से आती है। नए परिपत्र या संस्करण config/clauses.yaml में जोड़ें और दोबारा चलाएँ, प्रोग्राम बदलने की ज़रूरत नहीं।"],
    ["#limitsTable", "Limits applied", "The design limits used by the checks, each with its clause.", "लागू सीमाएँ", "जाँच में इस्तेमाल हुई डिज़ाइन सीमाएँ, उनके नियम खंड के साथ।"],
    ["#editionsTable", "Code editions", "Known editions of each code. Citing a superseded edition is raised as an observation.", "नियम पुस्तक के संस्करण", "हर कोड के कौन-कौन से संस्करण हैं। पुराना संस्करण इस्तेमाल हुआ हो तो उसे कमी के रूप में दिखाया जाता है।"],
  ],
  letter: [
    ["#letterAll", "What goes out", "By default only confirmed observations go out. Tick to include those not yet confirmed.", "क्या भेजा जाएगा", "शुरू में सिर्फ़ सही मानी गई कमियाँ जाती हैं। बाकी भी जोड़नी हों तो टिक करें।"],
    ["#memoDocx", "Review memorandum", "NHAI's appraisal record in Word: every file's fingerprint, a numbered observation table with columns for the consultant's reply and your decision, and the checks that could not be validated.", "जाँच नोट", "Word में जाँच का रिकॉर्ड: हर फ़ाइल की पहचान, सलाहकार के जवाब और आपके फ़ैसले के कॉलम वाली तालिका, और जो जाँचें नहीं हो पाईं।"],
    ["#letterDocx", "Letter", "The covering letter to the consultant, grouped by severity.", "पत्र", "सलाहकार को भेजा जाने वाला पत्र, गंभीरता के हिसाब से।"],
    ["#letterOut", "Preview", "Exactly what will be sent. Wording marked AI was written from the evidence and passed the number check.", "पहले देखें", "जो भेजा जाएगा, ठीक वही। 'AI' लिखा हिस्सा सबूत से लिखा गया है और उसके अंक जाँचे गए हैं।"],
    ["#letterSum", "Before sending", "What the letter carries, and what is still open: undecided Critical observations, verdicts, your name.", "भेजने से पहले", "पत्र में कितनी कमियाँ जाएँगी, और क्या अभी बाकी है: बिना तय गंभीर कमियाँ, फ़ैसले, आपका नाम।"],
  ],
  compare: [
    ["#baselineBtn", "Baseline", "Consultants resubmit. Save today's observations as the baseline before re-running on the revised DPR.", "तुलना के लिए सहेजें", "सलाहकार सुधरी हुई DPR देंगे। दोबारा जाँच से पहले आज की कमियाँ सहेज लें, ताकि बाद में तुलना हो सके।"],
    ["#compareOut", "What changed", "After the re-run: what was resolved, what is new, and where a value changed but the problem remains.", "क्या बदला", "दोबारा जाँच के बाद: क्या ठीक हुआ, क्या नया आया, और कहाँ मान बदला पर कमी बनी रही।"],
    ["#stmt", "Compliance statement", "Paste the consultant's replies. Each reply is matched to an observation.", "सलाहकार का जवाब", "सलाहकार के जवाब यहाँ चिपकाएँ। हर जवाब अपनी कमी से मिलाया जाता है।"],
    ["#stmtBtn", "Check replies", "A claimed fix is verified by the re-run, by the rules and not the AI: if the check still raises it, the fix is not verified.", "जवाब जाँचें", "बताया गया सुधार नियमों से दोबारा जाँचा जाता है, AI से नहीं: अगर कमी फिर भी मिले तो सुधार नहीं माना जाता।"],
  ],
  documents: [
    ["#projDocs", "DPR documents", "Drop all the files at once: each is matched to its document by its name. A missing document is fine; the checks that need it say so. Then run the review.", "DPR फ़ाइलें", "सारी फ़ाइलें एक साथ छोड़ें: हर फ़ाइल अपने नाम से सही जगह लगती है। कोई फ़ाइल न हो तो भी चलेगा; जिस जाँच को उसकी ज़रूरत है वह बता देगी। फिर जाँच चलाएँ।"],
    ["#docTable", "Files as reviewed", "Written by the run: pages, readable text and the SHA-256 fingerprint of every file, which is recorded in the audit trail.", "जाँची गई फ़ाइलें", "जाँच के समय लिखा जाता है: हर फ़ाइल के पेज, पढ़ने लायक हिस्सा और उसकी पहचान (SHA-256), जो रिकॉर्ड में दर्ज होती है।"],
  ],
  audit: [
    ["#chainStatus", "Tamper check", "Each entry is hash-chained to the one before it. If anyone edits the database outside the app, the chain breaks and it shows here.", "छेड़छाड़ जाँच", "रिकॉर्ड की हर लाइन पिछली से जुड़ी है। अगर कोई ऐप के बाहर से रिकॉर्ड बदले, तो जोड़ टूटता है और यहाँ दिख जाता है।"],
    ["#auditTable", "Audit trail", "Every verdict, run and export, with who and when. Entries are added, never changed or deleted.", "काम का रिकॉर्ड", "हर फ़ैसला, हर जाँच और हर डाउनलोड: किसने और कब। लाइनें सिर्फ़ जुड़ती हैं, कभी बदली या हटाई नहीं जातीं।"],
    ["#memoryTable", "Review memory", "How often officers confirmed or rejected each check. A check that is often rejected needs tuning.", "पिछली जाँचों से सीख", "अधिकारियों ने हर जाँच को कितनी बार सही या गलत माना। जो जाँच बार-बार गलत निकले, उसे सुधारना चाहिए।"],
  ],
  ai: [
    ["#aiStatus", "AI second opinion", "A language model reads each observation with the source text around its evidence and gives a second opinion. It never adds findings.", "AI की राय", "AI हर कमी को उसके सबूत के आसपास का हिस्सा पढ़कर दूसरी राय देता है। यह कभी नई कमी नहीं जोड़ता।"],
    ["#aiRunBtn", "Run it", "Runs for every observation. Wording with numbers not found in the evidence is rejected. With a local model, no project data leaves NHAI.", "चलाएँ", "हर कमी के लिए चलता है। जिन अंकों का सबूत में ज़िक्र नहीं, वह जवाब नहीं लिया जाता। इसी कंप्यूटर का AI हो तो कोई डेटा बाहर नहीं जाता।"],
    ["#aiSummary", "Summary", "Top risks and root causes, each linked to its observations.", "सारांश", "सबसे बड़े खतरे और असली वजहें, हर एक अपनी कमियों से जुड़ा।"],
  ],
  ask: [
    ["#chatSuggest", "Quick questions", "Start with one of these, or ask your own.", "झटपट सवाल", "इनमें से किसी से शुरू करें, या अपना सवाल पूछें।"],
    ["#chatForm", "Ask", "Ask about chainages, structures, curves or observations. The assistant looks up the review data and cites observation ids and pages; it does not decide compliance.", "पूछें", "चेनेज, पुल-पुलिया, मोड़ या कमियों के बारे में पूछें। जवाब में कमी नंबर और पेज मिलते हैं; यह मंज़ूरी का फ़ैसला नहीं करता।"],
  ],
  run: [
    ["#runBtn", "Run review", "Fingerprints every document, reads it, links the items and runs all checks, in about 2 minutes. Your verdicts are kept.", "जाँच चलाएँ", "हर फ़ाइल को पढ़ना, जोड़ना और सारी जाँचें, लगभग 2 मिनट में। आपके फ़ैसले सुरक्षित रहते हैं।"],
    ["#runLog", "Steps", "Each step with its time and output.", "चरण", "हर चरण, उसके समय और नतीजे के साथ।"],
  ],
};
const TOUR_UI = { en: ["Back", "Next", "Done"], hi: ["पीछे", "आगे", "ठीक है"] };
let tour = null;  // { view, steps, i }
const viewNow = () => (location.hash || "#projects").slice(1) in TOUR ? (location.hash || "#projects").slice(1) : "overview";
const shownEl = (sel) => { const e = document.querySelector(sel); return e && e.getClientRects().length ? e : null; };

function openTour(view = viewNow()) {
  const steps = (TOUR[view] || []).filter(([sel]) => shownEl(sel));
  if (!steps.length) return;
  tour = { view, steps, i: 0 };
  $("#tour").hidden = false; $("#tour").classList.add("jump"); document.body.classList.add("touring");
  showStep(); $("#tourNext").focus();
  requestAnimationFrame(() => requestAnimationFrame(() => $("#tour").classList.remove("jump")));  // first step appears in place; later steps glide
}
function closeTour() {
  if (!tour) return;
  localStorage.setItem(`ms-guide-${tour.view}`, "1");
  tour = null; $("#tour").hidden = true; document.body.classList.remove("touring");
  markGuide(); $("#infoBtn").focus();
}
function showStep() {
  const [sel, enT, enB, hiT, hiB] = tour.steps[tour.i], hi = lang === "hi", ui = TOUR_UI[hi ? "hi" : "en"], last = tour.i === tour.steps.length - 1;
  $("#tourTitle").textContent = hi ? hiT : enT; $("#tourBody").textContent = hi ? hiB : enB;
  $("#tourStep").textContent = `${tour.i + 1} / ${tour.steps.length}`;
  $("#tourBack").textContent = ui[0]; $("#tourBack").hidden = tour.i === 0;
  $("#tourNext").textContent = last ? ui[2] : ui[1];
  const el = shownEl(sel);
  if (el) {  // bring the part into view with room below it for the card
    el.scrollIntoView({ block: "nearest", inline: "nearest" });
    const r = el.getBoundingClientRect(), ch = $(".tour-card").offsetHeight || 200;
    if (r.top < 70 || r.bottom + ch + 30 > innerHeight) window.scrollBy(0, r.top - 80);
  }
  placeTour();
}
function placeTour() {
  if (!tour) return;
  const el = shownEl(tour.steps[tour.i][0]), ring = $(".tour-ring"), card = $(".tour-card");
  if (!el) return;
  const W = innerWidth, H = innerHeight, pad = 6, r = el.getBoundingClientRect();
  const top = Math.max(4, r.top - pad), left = Math.max(4, r.left - pad);
  const bottom = Math.min(H - 4, r.bottom + pad), right = Math.min(W - 4, r.right + pad);
  Object.assign(ring.style, { top: `${top}px`, left: `${left}px`, width: `${right - left}px`, height: `${Math.max(0, bottom - top)}px` });
  const cw = card.offsetWidth, ch = card.offsetHeight, gap = 12;
  const clampX = (v) => Math.min(Math.max(8, v), W - cw - 8), clampY = (v) => Math.min(Math.max(8, v), H - ch - 8);
  let x, y;  // below, above, right of, left of the lit part; if none fits, the corner it covers least
  if (bottom + gap + ch <= H - 8) { y = bottom + gap; x = clampX(left); }
  else if (top - gap - ch >= 8) { y = top - gap - ch; x = clampX(left); }
  else if (right + gap + cw <= W - 8) { x = right + gap; y = clampY(top); }
  else if (left - gap - cw >= 8) { x = left - gap - cw; y = clampY(top); }
  else { x = W - cw - 16; y = H - ch - 16; }
  card.style.top = `${y}px`; card.style.left = `${x}px`;
}
function markGuide() { $("#infoBtn").classList.toggle("new", !localStorage.getItem(`ms-guide-${viewNow()}`)); }

$("#infoBtn").addEventListener("click", () => (tour ? closeTour() : openTour()));
$("#tourClose").addEventListener("click", closeTour);
$("#tourBack").addEventListener("click", () => { if (tour.i > 0) { tour.i--; showStep(); } });
$("#tourNext").addEventListener("click", () => { if (tour.i < tour.steps.length - 1) { tour.i++; showStep(); } else closeTour(); });
window.addEventListener("resize", placeTour);
document.addEventListener("scroll", placeTour, true);
window.addEventListener("hashchange", () => { if (tour) closeTour(); markGuide(); });
document.addEventListener("keydown", (e) => {
  if (tour) {
    if (e.key === "Escape") { e.preventDefault(); closeTour(); }
    else if (e.key === "ArrowRight") { e.preventDefault(); $("#tourNext").click(); }
    else if (e.key === "ArrowLeft" && tour.i > 0) { e.preventDefault(); $("#tourBack").click(); }
    e.stopImmediatePropagation();
    return;
  }
  if (e.target.matches?.("input, textarea, select") || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === "?" || (e.key.toLowerCase() === "i" && $("#modal").hidden)) { e.preventDefault(); openTour(); }
}, true);
