import { useState, useEffect, useRef, useCallback } from 'react'
import { supabase } from './supabase.js'
import { LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer } from 'recharts'

// ─── CONSTANTS ────────────────────────────────────────────────────────────────
const USERS = {
  louis: {
    name: 'Louis',
    color: '#00e5ff',
    glow: '#00e5ff44',
    avatar: 'L',
    profile: 'Pratique la musculation depuis 3 ans, régulier depuis 1 an (4x/sem min). Bonne base de force. Ne court pas. Sait nager. Prévoit un vélo de route.',
  },
  romain: {
    name: 'Romain',
    color: '#ff6b35',
    glow: '#ff6b3544',
    avatar: 'R',
    profile: 'Reprend le sport de zéro. Ne court pas. Sait nager. A un VTT, prévoit un vélo de route.',
  },
}

const RACE_DATE = new Date('2026-12-15')

const DISCIPLINES = ['Natation', 'Vélo', 'Course à pied', 'Musculation', 'Brick', 'Récupération active']
const DISC_ICONS = { Natation: '🏊', Vélo: '🚴', 'Course à pied': '🏃', Musculation: '💪', Brick: '⚡', 'Récupération active': '🧘' }
const DISC_COLORS = { Natation: '#3b82f6', Vélo: '#f59e0b', 'Course à pied': '#10b981', Musculation: '#8b5cf6', Brick: '#ec4899', 'Récupération active': '#6b7280' }

const MILESTONES = {
  Natation: { label: '750m sans s\'arrêter', target: 750, unit: 'm', toKm: 0.001 },
  Vélo: { label: '20km à rythme soutenu', target: 20, unit: 'km', toKm: 1 },
  'Course à pied': { label: '5km sans marcher', target: 5, unit: 'km', toKm: 1 },
}

const PLAN = {
  louis: [
    { phase: 'Fondation', weeks: '1–4', color: '#3b82f6', desc: '3 séances/sem. Musculation 2x/sem gainage + force fonctionnelle. Volumes bas, RPE 5–6.' },
    { phase: 'Développement', weeks: '5–12', color: '#8b5cf6', desc: '4 séances/sem. Bricks introduits. Musculation 1x/sem. +10% volume/sem, récup S4/S8.' },
    { phase: 'Spécifique', weeks: '13–20', color: '#f59e0b', desc: '5 séances/sem. Bricks réguliers. Gainage uniquement. Allures cibles travaillées.' },
    { phase: 'Affûtage', weeks: '21–24', color: '#10b981', desc: 'Volume -40%. Intensité maintenue. Simulation course semaine 23.' },
  ],
  romain: [
    { phase: 'Fondation', weeks: '1–6', color: '#3b82f6', desc: '2 séances/sem. Priorité : courir 20min + nager 200m. Très progressif, RPE 4–5.' },
    { phase: 'Développement', weeks: '7–14', color: '#8b5cf6', desc: '3 séances/sem. Vélo introduit. Premiers bricks courts en fin de bloc.' },
    { phase: 'Spécifique', weeks: '15–20', color: '#f59e0b', desc: '4 séances/sem. Bricks. Atteindre les distances cibles sur chaque discipline.' },
    { phase: 'Affûtage', weeks: '21–24', color: '#10b981', desc: 'Volume réduit. Confiance + récupération. Simulation course semaine 23.' },
  ],
}

// ─── AI ───────────────────────────────────────────────────────────────────────
async function callClaude(system, userMsg, history = []) {
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: 'claude-sonnet-4-20250514',
      max_tokens: 1000,
      system,
      messages: [...history, { role: 'user', content: userMsg }],
    }),
  })
  const data = await res.json()
  return data.content?.map(b => b.text || '').join('') || 'Erreur IA.'
}

function buildCoachSystem(userId, sessions, wellness) {
  const recentSessions = sessions.filter(s => s.user_id === userId).slice(-15)
  const recentWellness = wellness.filter(w => w.user_id === userId).slice(-7)
  const u = USERS[userId]
  return `Tu es un coach expert en triathlon Sprint, préparation physique et nutrition sportive. Tu es aussi un partenaire motivant et bienveillant.

PROFIL : ${u.name}
${u.profile}

OBJECTIF : Triathlon Sprint (750m nat / 20km vélo / 5km CAP) — Décembre 2026.
Début préparation structurée : Juin 2026.
Phases : Fondation (juin-août) → Développement (sept-oct) → Spécifique (nov) → Affûtage (déc).

SÉANCES RÉCENTES :
${recentSessions.map(s => `• ${s.date} | ${s.discipline} | ${s.duration}min${s.distance ? ` | ${s.distance}${s.distance_unit}` : ''} | RPE ${s.rpe}/10${s.notes ? ` | "${s.notes}"` : ''}`).join('\n') || 'Aucune séance encore.'}

BIEN-ÊTRE RÉCENT :
${recentWellness.map(w => `• ${w.date} | Sommeil ${w.sleep}/5 | Fatigue ${w.fatigue}/5 | Humeur ${w.mood}/5`).join('\n') || 'Aucune donnée.'}

RÈGLES :
- Réponds en français, de façon directe, concrète et motivante
- Analyse la charge globale (volume + intensité + récupération)
- Alerte si surcharge ou sous-récupération détectée
- Pour la nutrition : donne des macros et du timing précis
- Tu connais aussi le profil de l'autre utilisateur si on te pose des questions comparatives`
}

// ─── HELPERS ─────────────────────────────────────────────────────────────────
function daysLeft() { return Math.max(0, Math.ceil((RACE_DATE - new Date()) / 86400000)) }
function todayStr() { return new Date().toISOString().slice(0, 10) }

function weekStart() {
  const d = new Date()
  d.setDate(d.getDate() - d.getDay() + 1)
  d.setHours(0, 0, 0, 0)
  return d
}

// ─── UI PRIMITIVES ────────────────────────────────────────────────────────────
const css = {
  card: {
    background: 'rgba(255,255,255,0.03)',
    border: '1px solid rgba(255,255,255,0.07)',
    borderRadius: 18,
    padding: 20,
  },
  input: {
    background: 'rgba(255,255,255,0.06)',
    border: '1px solid rgba(255,255,255,0.1)',
    borderRadius: 10,
    color: '#fff',
    padding: '10px 14px',
    fontSize: 14,
    width: '100%',
    outline: 'none',
    fontFamily: 'inherit',
  },
  label: {
    fontSize: 10,
    color: '#666',
    letterSpacing: 1.5,
    textTransform: 'uppercase',
    fontFamily: 'monospace',
    marginBottom: 6,
    display: 'block',
  },
}

function Card({ children, style }) {
  return <div style={{ ...css.card, ...style }}>{children}</div>
}

function Btn({ children, onClick, disabled, color = '#00e5ff', variant = 'primary', style }) {
  const base = {
    padding: '11px 20px', borderRadius: 10, border: 'none',
    fontWeight: 700, fontSize: 14, cursor: disabled ? 'not-allowed' : 'pointer',
    fontFamily: 'inherit', transition: 'all 0.2s', ...style,
  }
  const styles = {
    primary: { background: disabled ? 'rgba(255,255,255,0.08)' : `linear-gradient(135deg, ${color}bb, ${color})`, color: disabled ? '#555' : '#000' },
    ghost: { background: `${color}15`, color, border: `1px solid ${color}33` },
  }
  return <button onClick={onClick} disabled={disabled} style={{ ...base, ...styles[variant] }}>{children}</button>
}

function Badge({ children, color = '#00e5ff' }) {
  return (
    <span style={{
      background: `${color}1a`, color, border: `1px solid ${color}33`,
      borderRadius: 99, padding: '2px 10px', fontSize: 11, fontWeight: 700, fontFamily: 'monospace',
    }}>{children}</span>
  )
}

function Avatar({ uid, size = 36 }) {
  const u = USERS[uid]
  return (
    <div style={{
      width: size, height: size, borderRadius: '50%',
      background: `radial-gradient(circle at 35% 35%, ${u.color}33, ${u.color}11)`,
      border: `2px solid ${u.color}`,
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      fontSize: size * 0.42, fontWeight: 800, color: u.color, flexShrink: 0,
    }}>{u.avatar}</div>
  )
}

function PBar({ value, max, color = '#00e5ff', h = 6 }) {
  const pct = Math.min(100, max > 0 ? (value / max) * 100 : 0)
  return (
    <div style={{ background: 'rgba(255,255,255,0.07)', borderRadius: 99, height: h, overflow: 'hidden' }}>
      <div style={{ width: `${pct}%`, height: '100%', borderRadius: 99, background: `linear-gradient(90deg, ${color}88, ${color})`, transition: 'width 0.8s cubic-bezier(.4,0,.2,1)' }} />
    </div>
  )
}

function Spinner() {
  return (
    <div style={{ display: 'flex', justifyContent: 'center', padding: 20 }}>
      <div style={{ width: 24, height: 24, border: '3px solid rgba(255,255,255,0.1)', borderTop: '3px solid #00e5ff', borderRadius: '50%', animation: 'spin 0.8s linear infinite' }} />
    </div>
  )
}

// ─── COUNTDOWN ───────────────────────────────────────────────────────────────
function Countdown() {
  const d = daysLeft()
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.08)', borderRadius: 12, padding: '8px 16px' }}>
      <span>🏁</span>
      <div>
        <div style={{ fontSize: 9, color: '#666', letterSpacing: 2, fontFamily: 'monospace', textTransform: 'uppercase' }}>Course dans</div>
        <div style={{ fontSize: 18, fontWeight: 900, color: '#00e5ff', fontFamily: 'monospace', lineHeight: 1 }}>J-{d}</div>
      </div>
    </div>
  )
}

// ─── WELLNESS ────────────────────────────────────────────────────────────────
function WellnessForm({ uid, wellness, onSave }) {
  const today = todayStr()
  const existing = wellness.find(w => w.user_id === uid && w.date === today)
  const [sleep, setSleep] = useState(existing?.sleep || 3)
  const [fatigue, setFatigue] = useState(existing?.fatigue || 3)
  const [mood, setMood] = useState(existing?.mood || 3)
  const [saved, setSaved] = useState(!!existing)
  const [loading, setLoading] = useState(false)

  const emojis = { sleep: ['😴','😞','😐','😊','🤩'], fatigue: ['🤩','😊','😐','😞','😴'], mood: ['😞','😐','😊','😄','🤩'] }
  const score = Math.round(((sleep + (6 - fatigue) + mood) / 13) * 100)
  const scoreColor = score >= 70 ? '#10b981' : score >= 40 ? '#f59e0b' : '#ef4444'

  async function save() {
    setLoading(true)
    const entry = { user_id: uid, date: today, sleep, fatigue, mood }
    await supabase.from('wellness').upsert(entry, { onConflict: 'user_id,date' })
    onSave()
    setSaved(true)
    setLoading(false)
  }

  const Sl = ({ label, val, setVal, key2, emKey }) => (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
        <span style={{ fontSize: 11, color: '#888', fontFamily: 'monospace', letterSpacing: 1 }}>{label}</span>
        <span style={{ fontSize: 20 }}>{emojis[emKey][val - 1]}</span>
      </div>
      <input type="range" min="1" max="5" value={val}
        onChange={e => { setVal(+e.target.value); setSaved(false) }}
        style={{ width: '100%', accentColor: USERS[uid].color }} />
    </div>
  )

  return (
    <Card>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
        <div style={{ fontSize: 14, fontWeight: 700 }}>🌙 Check-in matin — <span style={{ color: USERS[uid].color }}>{USERS[uid].name}</span></div>
        <Badge color={scoreColor}>Score {score}%</Badge>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginBottom: 16 }}>
        <Sl label="SOMMEIL" val={sleep} setVal={setSleep} emKey="sleep" />
        <Sl label="ÉNERGIE" val={6 - fatigue} setVal={v => setFatigue(6 - v)} emKey="fatigue" />
        <Sl label="HUMEUR" val={mood} setVal={setMood} emKey="mood" />
      </div>
      <Btn onClick={save} disabled={saved || loading} color={USERS[uid].color} style={{ width: '100%' }}>
        {loading ? '⏳ Enregistrement...' : saved ? '✅ Check-in enregistré' : 'Enregistrer le check-in'}
      </Btn>
    </Card>
  )
}

// ─── SESSION FORM ─────────────────────────────────────────────────────────────
function SessionForm({ uid, sessions, onSave, onAnalyze }) {
  const [f, setF] = useState({
    date: todayStr(), discipline: 'Course à pied', duration: '', distance: '',
    distance_unit: 'km', pace: '', hr_avg: '', hr_max: '', rpe: '6', conditions: '', notes: '',
  })
  const [loading, setLoading] = useState(false)
  const upd = (k, v) => setF(p => ({ ...p, [k]: v }))

  const lastSame = sessions.filter(s => s.user_id === uid && s.discipline === f.discipline)
    .sort((a, b) => new Date(b.date) - new Date(a.date))[0]

  const delta = lastSame && f.distance && lastSame.distance
    ? ((+f.distance - +lastSame.distance) / +lastSame.distance * 100).toFixed(1) : null

  async function submit() {
    if (!f.duration) return
    setLoading(true)
    const session = { ...f, user_id: uid, duration: +f.duration, distance: f.distance ? +f.distance : null, hr_avg: f.hr_avg ? +f.hr_avg : null, hr_max: f.hr_max ? +f.hr_max : null, rpe: +f.rpe }
    await supabase.from('sessions').insert(session)
    await onSave()
    await onAnalyze(session, lastSame)
    setF(p => ({ ...p, duration: '', distance: '', pace: '', hr_avg: '', hr_max: '', rpe: '6', notes: '' }))
    setLoading(false)
  }

  const inp = (extra = {}) => ({ style: { ...css.input, ...extra.style }, ...extra })

  return (
    <Card>
      <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 18 }}>
        📝 Nouvelle séance — <span style={{ color: USERS[uid].color }}>{USERS[uid].name}</span>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
        <div>
          <label style={css.label}>Date</label>
          <input type="date" value={f.date} onChange={e => upd('date', e.target.value)} {...inp()} />
        </div>
        <div>
          <label style={css.label}>Discipline</label>
          <select value={f.discipline} onChange={e => upd('discipline', e.target.value)} {...inp()}>
            {DISCIPLINES.map(d => <option key={d} value={d}>{DISC_ICONS[d]} {d}</option>)}
          </select>
        </div>
        <div>
          <label style={css.label}>Durée (min) *</label>
          <input type="number" value={f.duration} onChange={e => upd('duration', e.target.value)} placeholder="45" {...inp()} />
        </div>
        <div>
          <label style={css.label}>Distance</label>
          <div style={{ display: 'flex', gap: 6 }}>
            <input type="number" value={f.distance} onChange={e => upd('distance', e.target.value)} placeholder="5" {...inp({ style: { ...css.input, flex: 1, width: 'auto' } })} />
            <select value={f.distance_unit} onChange={e => upd('distance_unit', e.target.value)} {...inp({ style: { ...css.input, width: 68 } })}>
              <option>km</option><option>m</option>
            </select>
          </div>
        </div>
        <div>
          <label style={css.label}>Allure / Vitesse</label>
          <input value={f.pace} onChange={e => upd('pace', e.target.value)} placeholder="5:30/km" {...inp()} />
        </div>
        <div>
          <label style={css.label}>RPE {f.rpe}/10</label>
          <input type="range" min="1" max="10" value={f.rpe} onChange={e => upd('rpe', e.target.value)}
            style={{ width: '100%', marginTop: 10, accentColor: USERS[uid].color }} />
        </div>
        <div>
          <label style={css.label}>FC Moy (bpm)</label>
          <input type="number" value={f.hr_avg} onChange={e => upd('hr_avg', e.target.value)} placeholder="145" {...inp()} />
        </div>
        <div>
          <label style={css.label}>FC Max (bpm)</label>
          <input type="number" value={f.hr_max} onChange={e => upd('hr_max', e.target.value)} placeholder="172" {...inp()} />
        </div>
        <div style={{ gridColumn: '1/-1' }}>
          <label style={css.label}>Conditions</label>
          <input value={f.conditions} onChange={e => upd('conditions', e.target.value)} placeholder="Piste, 18°C, vent faible..." {...inp()} />
        </div>
        <div style={{ gridColumn: '1/-1' }}>
          <label style={css.label}>Notes libres</label>
          <textarea value={f.notes} onChange={e => upd('notes', e.target.value)}
            placeholder="Ressenti, points à travailler..." rows={3}
            style={{ ...css.input, resize: 'vertical' }} />
        </div>
      </div>

      {lastSame && (
        <div style={{ marginTop: 12, padding: '10px 14px', background: 'rgba(255,255,255,0.03)', borderRadius: 10, border: '1px solid rgba(255,255,255,0.06)', fontSize: 12, display: 'flex', gap: 14, flexWrap: 'wrap', alignItems: 'center' }}>
          <span style={{ color: '#666' }}>Dernière {f.discipline} ({lastSame.date}) :</span>
          <span>⏱ {lastSame.duration}min</span>
          {lastSame.distance && <span>📏 {lastSame.distance}{lastSame.distance_unit}</span>}
          {lastSame.pace && <span>⚡ {lastSame.pace}</span>}
          {delta !== null && (
            <span style={{ fontWeight: 700, color: +delta >= 0 ? '#10b981' : '#ef4444' }}>
              {+delta >= 0 ? '▲' : '▼'} {Math.abs(delta)}%
            </span>
          )}
        </div>
      )}

      <Btn onClick={submit} disabled={loading || !f.duration} color={USERS[uid].color} style={{ width: '100%', marginTop: 14, padding: '13px 0' }}>
        {loading ? '⏳ Enregistrement + analyse IA...' : '✅ Enregistrer la séance'}
      </Btn>
    </Card>
  )
}

// ─── MILESTONES ───────────────────────────────────────────────────────────────
function Milestones({ uid, sessions }) {
  const userS = sessions.filter(s => s.user_id === uid)
  return (
    <Card>
      <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 16 }}>🎯 Jalons — <span style={{ color: USERS[uid].color }}>{USERS[uid].name}</span></div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {Object.entries(MILESTONES).map(([disc, m]) => {
          const best = userS.filter(s => s.discipline === disc && s.distance)
            .reduce((max, s) => Math.max(max, +s.distance * (s.distance_unit === 'm' ? m.toKm : 1)), 0)
          const targetInKm = m.target * m.toKm
          const pct = Math.min(100, targetInKm > 0 ? (best / targetInKm) * 100 : 0)
          const done = pct >= 100
          const displayBest = m.unit === 'm' ? Math.round(best / m.toKm) : best.toFixed(1)
          return (
            <div key={disc}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6, fontSize: 13 }}>
                <span>{DISC_ICONS[disc]} {m.label}</span>
                <span style={{ fontWeight: 700, color: done ? '#10b981' : USERS[uid].color }}>
                  {done ? '🏆 Atteint !' : `${displayBest}/${m.target}${m.unit}`}
                </span>
              </div>
              <PBar value={pct} max={100} color={done ? '#10b981' : USERS[uid].color} h={8} />
            </div>
          )
        })}
      </div>
    </Card>
  )
}

// ─── HISTORY ─────────────────────────────────────────────────────────────────
function History({ uid, sessions }) {
  const list = sessions.filter(s => s.user_id === uid).sort((a, b) => new Date(b.date) - new Date(a.date)).slice(0, 12)
  return (
    <Card>
      <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 14 }}>📋 Historique — <span style={{ color: USERS[uid].color }}>{USERS[uid].name}</span></div>
      {list.length === 0 && <div style={{ color: '#555', fontSize: 14, textAlign: 'center', padding: 20 }}>Aucune séance encore. Lance-toi ! 💪</div>}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {list.map(s => (
          <div key={s.id} style={{ display: 'flex', gap: 12, alignItems: 'center', padding: '10px 12px', background: 'rgba(255,255,255,0.02)', borderRadius: 10, fontSize: 13 }}>
            <span style={{ fontSize: 22 }}>{DISC_ICONS[s.discipline]}</span>
            <div style={{ flex: 1 }}>
              <div style={{ fontWeight: 600 }}>{s.discipline}</div>
              <div style={{ color: '#666', fontSize: 11 }}>{s.date} {s.conditions && `· ${s.conditions}`}</div>
            </div>
            <div style={{ textAlign: 'right', marginRight: 8 }}>
              <div style={{ fontWeight: 700 }}>{s.duration}min</div>
              {s.distance && <div style={{ color: '#888', fontSize: 11 }}>{s.distance}{s.distance_unit}</div>}
            </div>
            <Badge color={DISC_COLORS[s.discipline] || USERS[uid].color}>RPE {s.rpe}</Badge>
          </div>
        ))}
      </div>
    </Card>
  )
}

// ─── MINI STATS ───────────────────────────────────────────────────────────────
function MiniStats({ uid, sessions, wellness }) {
  const ws = weekStart()
  const weekS = sessions.filter(s => s.user_id === uid && new Date(s.date) >= ws)
  const totalMin = weekS.reduce((a, s) => a + (s.duration || 0), 0)
  const lastWell = wellness.filter(w => w.user_id === uid).sort((a, b) => b.date.localeCompare(a.date))[0]
  const wellScore = lastWell ? Math.round(((lastWell.sleep + (6 - lastWell.fatigue) + lastWell.mood) / 13) * 100) : null

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: 10 }}>
      {[
        { icon: '📅', val: weekS.length, label: 'Séances / semaine' },
        { icon: '⏱', val: `${Math.floor(totalMin / 60)}h${String(totalMin % 60).padStart(2, '0')}`, label: 'Volume semaine' },
        { icon: '💚', val: wellScore !== null ? `${wellScore}%` : '—', label: 'Bien-être' },
      ].map(s => (
        <div key={s.label} style={{ ...css.card, textAlign: 'center', padding: '14px 8px' }}>
          <div style={{ fontSize: 24 }}>{s.icon}</div>
          <div style={{ fontSize: 22, fontWeight: 900, color: USERS[uid].color, marginTop: 4 }}>{s.val}</div>
          <div style={{ fontSize: 10, color: '#666', marginTop: 2 }}>{s.label}</div>
        </div>
      ))}
    </div>
  )
}

// ─── PROGRESSION CHART ───────────────────────────────────────────────────────
function ProgressChart({ uid, sessions }) {
  const [disc, setDisc] = useState('Course à pied')
  const color = DISC_COLORS[disc] || USERS[uid].color

  const byWeek = {}
  sessions.filter(s => s.user_id === uid && s.discipline === disc).forEach(s => {
    const d = new Date(s.date)
    d.setDate(d.getDate() - d.getDay() + 1)
    const wk = d.toISOString().slice(0, 10)
    if (!byWeek[wk]) byWeek[wk] = { week: wk, minutes: 0, sessions: 0 }
    byWeek[wk].minutes += s.duration || 0
    byWeek[wk].sessions += 1
  })
  const data = Object.values(byWeek).sort((a, b) => a.week.localeCompare(b.week)).slice(-8)

  return (
    <Card>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
        <div style={{ fontSize: 14, fontWeight: 700 }}>📈 Progression</div>
        <select value={disc} onChange={e => setDisc(e.target.value)}
          style={{ ...css.input, width: 'auto', fontSize: 12, padding: '6px 10px' }}>
          {DISCIPLINES.map(d => <option key={d} value={d}>{DISC_ICONS[d]} {d}</option>)}
        </select>
      </div>
      {data.length < 2 ? (
        <div style={{ textAlign: 'center', color: '#555', fontSize: 13, padding: 20 }}>Enregistre au moins 2 séances pour voir ta progression</div>
      ) : (
        <ResponsiveContainer width="100%" height={160}>
          <LineChart data={data}>
            <XAxis dataKey="week" tick={{ fontSize: 10, fill: '#666' }} tickFormatter={v => v.slice(5)} />
            <YAxis tick={{ fontSize: 10, fill: '#666' }} />
            <Tooltip contentStyle={{ background: '#111', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 8, fontSize: 12 }}
              formatter={v => [`${v} min`, 'Volume']} />
            <Line type="monotone" dataKey="minutes" stroke={color} strokeWidth={2} dot={{ fill: color, r: 4 }} />
          </LineChart>
        </ResponsiveContainer>
      )}
    </Card>
  )
}

// ─── DUEL ────────────────────────────────────────────────────────────────────
function Duel({ sessions, wellness }) {
  const ws = weekStart()
  const weekS = sessions.filter(s => new Date(s.date) >= ws)

  const stats = uid => {
    const uS = weekS.filter(s => s.user_id === uid)
    return {
      total: uS.length,
      minutes: uS.reduce((a, s) => a + (s.duration || 0), 0),
      byDisc: DISCIPLINES.reduce((acc, d) => {
        acc[d] = uS.filter(s => s.discipline === d).reduce((a, s) => a + (s.duration || 0), 0)
        return acc
      }, {}),
    }
  }

  const ls = stats('louis')
  const rs = stats('romain')

  return (
    <Card>
      <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 20, textAlign: 'center' }}>
        ⚡ Duel cette semaine
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
        {['louis', 'romain'].map(uid => (
          <div key={uid} style={{ textAlign: 'center' }}>
            <Avatar uid={uid} size={48} />
            <div style={{ fontSize: 28, fontWeight: 900, color: USERS[uid].color, marginTop: 8 }}>{stats(uid).total}</div>
            <div style={{ fontSize: 11, color: '#666' }}>séances</div>
            <div style={{ fontSize: 13, fontWeight: 700, color: USERS[uid].color, marginTop: 4 }}>
              {Math.floor(stats(uid).minutes / 60)}h{String(stats(uid).minutes % 60).padStart(2, '0')}
            </div>
          </div>
        ))}
        <div style={{ fontSize: 32, color: '#444' }}>VS</div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {DISCIPLINES.slice(0, 4).map(d => {
          const lm = ls.byDisc[d], rm = rs.byDisc[d], tot = lm + rm
          const lpct = tot ? (lm / tot) * 100 : 50
          const winner = lm > rm ? 'louis' : rm > lm ? 'romain' : null
          return (
            <div key={d}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, marginBottom: 4, color: '#888' }}>
                <span style={{ color: USERS.louis.color }}>{lm}min</span>
                <span>{DISC_ICONS[d]} {d} {winner && <span style={{ color: USERS[winner].color }}>★</span>}</span>
                <span style={{ color: USERS.romain.color }}>{rm}min</span>
              </div>
              <div style={{ height: 8, background: 'rgba(255,255,255,0.05)', borderRadius: 99, overflow: 'hidden', display: 'flex' }}>
                <div style={{ width: `${lpct}%`, background: USERS.louis.color, transition: 'width 0.6s' }} />
                <div style={{ flex: 1, background: USERS.romain.color }} />
              </div>
            </div>
          )
        })}
      </div>
    </Card>
  )
}

// ─── TRAINING PLAN ───────────────────────────────────────────────────────────
function TrainingPlan({ uid }) {
  return (
    <Card>
      <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 16 }}>
        📅 Plan — <span style={{ color: USERS[uid].color }}>{USERS[uid].name}</span>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {PLAN[uid].map(p => (
          <div key={p.phase} style={{ padding: '14px', background: `${p.color}0d`, border: `1px solid ${p.color}2a`, borderRadius: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
              <span style={{ fontWeight: 700, color: p.color }}>{p.phase}</span>
              <Badge color={p.color}>Semaines {p.weeks}</Badge>
            </div>
            <div style={{ fontSize: 13, color: '#bbb', lineHeight: 1.6 }}>{p.desc}</div>
          </div>
        ))}
      </div>
    </Card>
  )
}

// ─── AI CHAT ─────────────────────────────────────────────────────────────────
function AIChat({ uid, sessions, wellness }) {
  const [msgs, setMsgs] = useState([{
    role: 'assistant',
    content: `Salut ${USERS[uid].name} ! 👋 Je suis ton coach IA. J'ai accès à tout ton historique d'entraînement. Pose-moi n'importe quelle question : entraînement, nutrition, récupération, matériel, stratégie de course...`,
  }])
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  const bottom = useRef()

  useEffect(() => { bottom.current?.scrollIntoView({ behavior: 'smooth' }) }, [msgs])

  async function send() {
    if (!input.trim() || loading) return
    const txt = input.trim()
    setInput('')
    setMsgs(p => [...p, { role: 'user', content: txt }])
    setLoading(true)
    const history = msgs.slice(1).map(m => ({ role: m.role, content: m.content }))
    const reply = await callClaude(buildCoachSystem(uid, sessions, wellness), txt, history)
    setMsgs(p => [...p, { role: 'assistant', content: reply }])
    setLoading(false)
  }

  return (
    <Card style={{ display: 'flex', flexDirection: 'column', height: 500 }}>
      <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 14 }}>
        🤖 Coach IA — <span style={{ color: USERS[uid].color }}>{USERS[uid].name}</span>
      </div>
      <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 10, paddingRight: 4 }}>
        {msgs.map((m, i) => (
          <div key={i} style={{
            alignSelf: m.role === 'user' ? 'flex-end' : 'flex-start',
            maxWidth: '88%',
            background: m.role === 'user' ? `${USERS[uid].color}22` : 'rgba(255,255,255,0.05)',
            border: `1px solid ${m.role === 'user' ? USERS[uid].color + '44' : 'rgba(255,255,255,0.07)'}`,
            borderRadius: m.role === 'user' ? '16px 16px 4px 16px' : '16px 16px 16px 4px',
            padding: '10px 14px', fontSize: 13, lineHeight: 1.65, whiteSpace: 'pre-wrap',
          }}>{m.content}</div>
        ))}
        {loading && (
          <div style={{ alignSelf: 'flex-start', padding: '10px 14px', background: 'rgba(255,255,255,0.04)', borderRadius: 16, fontSize: 13, color: '#888' }}>
            ⏳ Le coach analyse...
          </div>
        )}
        <div ref={bottom} />
      </div>
      <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
        <input value={input} onChange={e => setInput(e.target.value)} onKeyDown={e => e.key === 'Enter' && send()}
          placeholder="Pose ta question au coach..."
          style={{ ...css.input, flex: 1 }} />
        <Btn onClick={send} disabled={loading || !input.trim()} color={USERS[uid].color} style={{ padding: '10px 18px' }}>↑</Btn>
      </div>
    </Card>
  )
}

// ─── AI POPUP ────────────────────────────────────────────────────────────────
function AIPopup({ text, onClose }) {
  if (!text) return null
  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.8)', zIndex: 200, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
      <div style={{ background: '#0f0f14', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 20, padding: 28, maxWidth: 480, width: '100%' }}>
        <div style={{ fontSize: 15, fontWeight: 800, marginBottom: 14 }}>🤖 Analyse du coach</div>
        <div style={{ fontSize: 13, lineHeight: 1.75, color: '#ccc', whiteSpace: 'pre-wrap' }}>{text}</div>
        <Btn onClick={onClose} variant="ghost" color="#888" style={{ width: '100%', marginTop: 20 }}>Fermer</Btn>
      </div>
    </div>
  )
}

// ─── MAIN APP ────────────────────────────────────────────────────────────────
export default function App() {
  const [uid, setUid] = useState('louis')
  const [tab, setTab] = useState('dashboard')
  const [sessions, setSessions] = useState([])
  const [wellness, setWellness] = useState([])
  const [analysis, setAnalysis] = useState(null)
  const [loading, setLoading] = useState(true)

  const fetchData = useCallback(async () => {
    const [{ data: s }, { data: w }] = await Promise.all([
      supabase.from('sessions').select('*').order('date', { ascending: false }),
      supabase.from('wellness').select('*').order('date', { ascending: false }),
    ])
    setSessions(s || [])
    setWellness(w || [])
    setLoading(false)
  }, [])

  useEffect(() => { fetchData() }, [fetchData])

  async function handleAnalyze(session, lastSame) {
    const sys = buildCoachSystem(uid, sessions, wellness)
    const msg = `Analyse cette séance que je viens d'enregistrer :
Discipline : ${session.discipline}
Durée : ${session.duration} min
Distance : ${session.distance ? `${session.distance}${session.distance_unit}` : 'non renseignée'}
RPE : ${session.rpe}/10
Notes : ${session.notes || 'aucune'}
${lastSame ? `\nComparaison avec la dernière ${session.discipline} (${lastSame.date}) :
- Durée : ${lastSame.duration} min / Distance : ${lastSame.distance || 'N/A'} / RPE : ${lastSame.rpe}/10` : '\nPremière séance de ce type enregistrée.'}

Donne une analyse courte (4–5 lignes) : feedback, comparaison, conseil pour la prochaine séance.`
    const reply = await callClaude(sys, msg)
    setAnalysis(reply)
  }

  const tabs = [
    { id: 'dashboard', label: 'Dashboard', icon: '📊' },
    { id: 'session', label: 'Séance', icon: '📝' },
    { id: 'coach', label: 'Coach IA', icon: '🤖' },
    { id: 'plan', label: 'Plan', icon: '📅' },
    { id: 'duel', label: 'Duel', icon: '⚡' },
  ]

  return (
    <div style={{ minHeight: '100vh', background: '#080810', color: '#e8e8f0', fontFamily: "'Outfit', 'DM Sans', system-ui, sans-serif" }}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Outfit:wght@300;400;600;700;800;900&display=swap');
        * { box-sizing: border-box; margin: 0; padding: 0; }
        ::-webkit-scrollbar { width: 3px; }
        ::-webkit-scrollbar-thumb { background: rgba(255,255,255,0.12); border-radius: 99px; }
        input, select, textarea { color-scheme: dark; }
        @keyframes spin { to { transform: rotate(360deg); } }
        @keyframes fadeUp { from { opacity: 0; transform: translateY(12px); } to { opacity: 1; transform: translateY(0); } }
        .tab-content { animation: fadeUp 0.3s ease; }
        button { transition: all 0.2s; }
        button:hover:not(:disabled) { filter: brightness(1.15); transform: translateY(-1px); }
        button:active:not(:disabled) { transform: translateY(0); }
      `}</style>

      {/* HEADER */}
      <div style={{
        position: 'sticky', top: 0, zIndex: 50,
        background: 'rgba(8,8,16,0.93)', backdropFilter: 'blur(20px)',
        borderBottom: '1px solid rgba(255,255,255,0.06)',
        padding: '12px 20px', display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap',
      }}>
        <div style={{ fontWeight: 900, fontSize: 18, letterSpacing: -0.5, flex: 1 }}>
          <span style={{ color: '#00e5ff' }}>TRI</span>
          <span style={{ color: '#ff6b35' }}>DUO</span>
          <span style={{ color: '#444', fontSize: 12, marginLeft: 8, fontWeight: 400 }}>2026</span>
        </div>
        <div style={{ display: 'flex', gap: 6 }}>
          {['louis', 'romain'].map(u => (
            <button key={u} onClick={() => setUid(u)} style={{
              display: 'flex', alignItems: 'center', gap: 7, padding: '6px 14px',
              borderRadius: 99, border: `1px solid ${uid === u ? USERS[u].color : 'rgba(255,255,255,0.08)'}`,
              background: uid === u ? `${USERS[u].color}18` : 'transparent',
              color: uid === u ? USERS[u].color : '#666',
              cursor: 'pointer', fontWeight: 700, fontSize: 13, fontFamily: 'inherit',
            }}>
              <Avatar uid={u} size={22} />
              {USERS[u].name}
            </button>
          ))}
        </div>
        <Countdown />
      </div>

      {/* CONTENT */}
      <div style={{ maxWidth: 700, margin: '0 auto', padding: '20px 16px 100px' }}>
        {loading ? <Spinner /> : (
          <div className="tab-content" key={tab + uid}>
            {tab === 'dashboard' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <MiniStats uid={uid} sessions={sessions} wellness={wellness} />
                <WellnessForm uid={uid} wellness={wellness} onSave={fetchData} />
                <Milestones uid={uid} sessions={sessions} />
                <ProgressChart uid={uid} sessions={sessions} />
                <History uid={uid} sessions={sessions} />
              </div>
            )}
            {tab === 'session' && (
              <SessionForm uid={uid} sessions={sessions} onSave={fetchData} onAnalyze={handleAnalyze} />
            )}
            {tab === 'coach' && (
              <AIChat uid={uid} sessions={sessions} wellness={wellness} />
            )}
            {tab === 'plan' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <TrainingPlan uid={uid} />
              </div>
            )}
            {tab === 'duel' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <Duel sessions={sessions} wellness={wellness} />
              </div>
            )}
          </div>
        )}
      </div>

      {/* BOTTOM NAV */}
      <nav style={{
        position: 'fixed', bottom: 0, left: 0, right: 0,
        background: 'rgba(8,8,16,0.97)', backdropFilter: 'blur(20px)',
        borderTop: '1px solid rgba(255,255,255,0.06)',
        display: 'flex', padding: '8px 0 max(8px, env(safe-area-inset-bottom))',
      }}>
        {tabs.map(t => (
          <button key={t.id} onClick={() => setTab(t.id)} style={{
            flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 3,
            background: 'none', border: 'none', cursor: 'pointer',
            color: tab === t.id ? USERS[uid].color : '#555',
            fontFamily: 'inherit', padding: '4px 0',
            transform: 'none',
          }}>
            <span style={{ fontSize: 20 }}>{t.icon}</span>
            <span style={{ fontSize: 10, fontWeight: tab === t.id ? 700 : 400 }}>{t.label}</span>
          </button>
        ))}
      </nav>

      <AIPopup text={analysis} onClose={() => setAnalysis(null)} />
    </div>
  )
}
