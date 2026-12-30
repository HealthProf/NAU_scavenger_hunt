// Turns a public NAU directory record into a short, student-friendly entry.
// Kept separate from add-professor.mjs so it can be unit tested offline.

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', ndash: '-', mdash: ', ' };

export function clean(s) {
  let t = String(s ?? '');
  // Directory text can be HTML-escaped twice.
  for (let i = 0; i < 2; i++) {
    t = t.replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&([a-z]+);/gi, (m, n) => ENT[n.toLowerCase()] ?? m);
  }
  return t.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
}

function shorten(s, max) {
  if (s.length <= max) return s;
  const cut = s.slice(0, max);
  const end = cut.lastIndexOf('. ');
  return end > max * 0.4 ? cut.slice(0, end + 1) : `${cut.slice(0, cut.lastIndexOf(' '))}...`;
}

const uniq = (a) => [...new Set(a.filter(Boolean))];
const phone = (p) => {
  const d = String(p ?? '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
  return d.length === 10 ? `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}` : '';
};

export function professorEntry(rec, { office } = {}) {
  const job = (rec.jobs || []).find((j) => j.primaryJob === 'Y') || rec.jobs?.[0] || {};
  const act = rec.activities || {};
  const facts = [];
  const add = (label, text) => { if (text) facts.push({ label, text }); };

  add('About', shorten(clean(rec.shortbio || act.biography?.[0]?.biography), 320));

  const courses = [...(rec.courses || [])].sort((a, b) => Number(b.strm) - Number(a.strm));
  const latest = courses.filter((c) => c.strm === courses[0].strm);
  add(latest.length ? `Courses (${clean(latest[0].n__term_descr)})` : '',
    uniq(latest.map((c) => `${clean(c.subject)} ${clean(c.catalog_nbr)}: ${clean(c.course_title_long || c.course_title)}`)).slice(0, 5).join('; '));

  const degrees = (act.degrees || []).filter((d) => d.degree && d.granting_institution)
    .sort((a, b) => Number(b.year_conferred || 0) - Number(a.year_conferred || 0));
  add('Education', degrees.slice(0, 3).map((d) => `${clean(d.degree)}${d.discipline ? ` in ${clean(d.discipline)}` : ''}, ${clean(d.granting_institution)}`).join('; '));

  const interests = act.interests || [];
  add('Teaching interests', shorten(uniq(interests.map((i) => clean(i.teaching))).join('; '), 200));
  add('Research interests', shorten(uniq(interests.map((i) => clean(i.research))).join('; '), 200));
  add('Teaches in', uniq((rec.programstaught || []).map((p) => clean(p.trnscr_descr))).slice(0, 4).join('; '));

  const dirOffice = rec.building && rec.room ? `${clean(rec.building)}${rec.bldg_cd ? ` (Building ${String(rec.bldg_cd).replace(/^0+/, '')})` : ''}, Room ${clean(rec.room)}` : '';
  return {
    id: String(rec.uid).toLowerCase(),
    name: clean(rec.fn || `${rec.givenName} ${rec.sn}`),
    pronouns: clean(rec.pronouns),
    title: clean(rec.rank || job.title),
    department: clean(job.deptDescr),
    office: clean(office) || dirOffice,
    email: clean(rec.nauEduWorkMail),
    phone: phone(rec.naueduworkphone),
    facts,
    source: `https://directory.nau.edu/person/${String(rec.uid).toLowerCase()}`,
  };
}
