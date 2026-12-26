import { useState } from 'react';
import {
  RotateCcw,
  Home,
  Brain,
  Send,
  ChevronDown,
  ChevronUp,
  AlertTriangle,
  CheckCircle2,
  Target,
  Loader2,
} from 'lucide-react';
import type {
  DebriefChatMessage,
  DebriefReport,
  SortieTelemetry,
} from '../game/types';

interface DebriefScreenProps {
  telemetry: SortieTelemetry;
  highScore: number;
  onPlayAgain: () => void;
  onReturnTitle: () => void;
  onDebriefSaved: (report: DebriefReport) => void;
}

export function DebriefScreen({
  telemetry,
  highScore,
  onPlayAgain,
  onReturnTitle,
  onDebriefSaved,
}: DebriefScreenProps) {
  const [report, setReport] = useState<DebriefReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showReasoning, setShowReasoning] = useState(false);

  const [messages, setMessages] = useState<DebriefChatMessage[]>([]);
  const [question, setQuestion] = useState('');
  const [chatLoading, setChatLoading] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);

  const outcomeStyles =
    telemetry.outcome === 'victory'
      ? { label: 'AIRSPACE SECURED · VICTORY', color: '#3ef29c', border: 'border-[#3ef29c]/60' }
      : telemetry.outcome === 'shot_down'
        ? { label: 'AIRFRAME LOST · SHOT DOWN', color: '#ff4d5a', border: 'border-[#ff4d5a]/60' }
        : telemetry.outcome === 'terrain_impact'
          ? { label: 'CFIT · TERRAIN IMPACT', color: '#ffb443', border: 'border-[#ffb443]/60' }
          : { label: 'SORTIE ABORTED', color: '#9fb4cb', border: 'border-[#94b3d6]/40' };

  async function requestDebrief() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/debrief', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ telemetry }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to generate debrief.');
      }
      const parsed = data as DebriefReport;
      setReport(parsed);
      onDebriefSaved(parsed);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reach tactical coach.');
    } finally {
      setLoading(false);
    }
  }

  async function askCoach(e: React.FormEvent) {
    e.preventDefault();
    const q = question.trim();
    if (!q || chatLoading) return;
    setQuestion('');
    setChatError(null);
    const nextHistory: DebriefChatMessage[] = [...messages, { role: 'user', text: q }];
    setMessages(nextHistory);
    setChatLoading(true);

    try {
      const res = await fetch('/api/debrief/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          telemetry,
          report,
          history: messages,
          question: q,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Coach could not respond.');
      }
      setMessages([
        ...nextHistory,
        {
          role: 'coach',
          text: data.answer,
          reasoningSummary: data.reasoningSummary,
        },
      ]);
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Coach communication interrupted.');
    } finally {
      setChatLoading(false);
    }
  }

  const quickPrompts = [
    'How do I manage speed & G-load better in canyon turns?',
    'Best tactics against Boss Ace Phase 2 missiles?',
    'How can I improve my cannon accuracy?',
  ];

  return (
    <div className="absolute inset-0 z-30 flex items-center justify-center bg-[#06090f]/86 p-4 sm:p-6">
      <div className="tactical-scroll max-h-[92vh] w-full max-w-5xl overflow-y-auto border border-[#94b3d6]/30 bg-[#0b121c] p-5 sm:p-7">
        {/* Header */}
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#94b3d6]/20 pb-4">
          <div>
            <div
              className="font-mono text-[11px] font-semibold tracking-[0.22em] uppercase"
              style={{ color: outcomeStyles.color }}
            >
              {outcomeStyles.label}
            </div>
            <h1 className="mt-1 font-display text-4xl font-extrabold tracking-[0.08em] text-[#f5f8fc] uppercase">
              MISSION DEBRIEF
            </h1>
            <p className="mt-1 font-mono text-xs text-[#9cb2c9]">{telemetry.fatalCause}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              onClick={onPlayAgain}
              className="flex cursor-pointer items-center gap-2 border border-[#3ef29c]/80 bg-[#10261e] px-5 py-2.5 font-display text-lg font-bold tracking-[0.14em] text-[#ecfff6] uppercase hover:bg-[#3ef29c] hover:text-[#081510]"
            >
              <RotateCcw className="h-4 w-4" />
              Fly Again
            </button>
            <button
              onClick={onReturnTitle}
              className="flex cursor-pointer items-center gap-2 border border-[#94b3d6]/30 bg-[#101824] px-4 py-2.5 font-mono text-xs tracking-wider text-[#cfdceb] uppercase hover:text-white"
            >
              <Home className="h-4 w-4" />
              Title
            </button>
          </div>
        </div>

        {/* Sortie Telemetry Strip */}
        <div className="mt-5 grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-6 font-mono tabular-nums">
          <StatCard label="SCORE" value={telemetry.score.toLocaleString()} sub={`BEST ${highScore.toLocaleString()}`} />
          <StatCard label="WAVE" value={`${telemetry.waveReached} / 06`} sub={`${telemetry.durationSec}s FLIGHT`} />
          <StatCard label="KILLS" value={`${telemetry.kills}`} sub={`${telemetry.bossKills} ACE`} />
          <StatCard label="GUN ACC" value={`${telemetry.accuracyPct}%`} sub={`${telemetry.shotsHit}/${telemetry.shotsFired}`} />
          <StatCard label="AVG SPD" value={`${telemetry.avgSpeedKts} KT`} sub={`MAX ${telemetry.maxSpeedKts}`} />
          <StatCard label="EVADED" value={`${telemetry.missilesEvaded}/${telemetry.incomingMissilesTotal}`} sub={`${telemetry.flaresDeployed} FLARES`} />
        </div>

        {/* Tactical Flight Coach — Gemini 4 Carbon (High Thinking) */}
        <div className="mt-6 border border-[#94b3d6]/28 bg-[#080e16] p-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#94b3d6]/16 pb-3">
            <div className="flex items-center gap-2.5">
              <Brain className="h-5 w-5 text-[#3ef29c]" />
              <div>
                <h2 className="font-display text-2xl font-bold tracking-[0.08em] text-[#f3f6fb] uppercase">
                  IRONWOOD — Tactical Flight Coach
                </h2>
                <div className="font-mono text-[10px] tracking-[0.16em] text-[#8fa6be] uppercase">
                  Deep Reasoning Debrief · High Thinking Mode
                </div>
              </div>
            </div>

            {!report && (
              <button
                onClick={requestDebrief}
                disabled={loading}
                className="flex cursor-pointer items-center gap-2 border border-[#ffb443]/80 bg-[#241a0a] px-4 py-2 font-mono text-xs font-semibold tracking-wider text-[#ffdfa6] uppercase hover:bg-[#ffb443] hover:text-[#161006] disabled:cursor-wait disabled:opacity-70"
              >
                {loading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Analyzing Telemetry...
                  </>
                ) : (
                  <>
                    <Brain className="h-4 w-4" />
                    Analyze Sortie
                  </>
                )}
              </button>
            )}
          </div>

          {error && (
            <div className="mt-4 flex items-start gap-2.5 border border-[#ff4d5a]/50 bg-[#260e14] p-3 text-xs text-[#ffd0d4]">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#ff4d5a]" />
              <span>{error}</span>
            </div>
          )}

          {!report && !loading && !error && (
            <p className="mt-4 text-sm leading-relaxed text-[#a8bdd4]">
              Run a deep tactical analysis on your exact flight telemetry — speed/energy curves,
              alpine terrain clearance, cannon vs. missile efficiency, flare timing, G-load peaks,
              and Boss Ace counter-tactics.
            </p>
          )}

          {report && (
            <div className="mt-4 space-y-5">
              {/* Grade & Headline */}
              <div className="flex flex-wrap items-center gap-4 border border-[#3ef29c]/30 bg-[#0d1c18] p-4">
                <div className="flex h-16 w-16 shrink-0 items-center justify-center border-2 border-[#3ef29c] font-display text-4xl font-extrabold text-[#3ef29c]">
                  {report.grade}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="font-display text-2xl font-bold tracking-wide text-[#f4f9f6] uppercase">
                    {report.headline}
                  </div>
                  <p className="mt-1 text-sm leading-relaxed text-[#c6d8cf]">
                    {report.executiveSummary}
                  </p>
                </div>
              </div>

              {/* Strengths & Mistakes */}
              <div className="grid gap-4 md:grid-cols-2">
                <div className="border border-[#3ef29c]/25 bg-[#0a1412] p-4">
                  <div className="mb-2.5 flex items-center gap-1.5 font-mono text-[11px] font-semibold tracking-[0.16em] text-[#3ef29c] uppercase">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Strengths
                  </div>
                  <ul className="space-y-2 text-xs leading-relaxed text-[#d3e3dc]">
                    {report.strengths.map((s, i) => (
                      <li key={i} className="flex gap-2">
                        <span className="text-[#3ef29c]">•</span>
                        <span>{s}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="border border-[#ff4d5a]/25 bg-[#150d10] p-4">
                  <div className="mb-2.5 flex items-center gap-1.5 font-mono text-[11px] font-semibold tracking-[0.16em] text-[#ff6f7a] uppercase">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    Critical Leaks
                  </div>
                  <ul className="space-y-2 text-xs leading-relaxed text-[#e6cfd3]">
                    {report.criticalMistakes.map((m, i) => (
                      <li key={i} className="flex gap-2">
                        <span className="text-[#ff6f7a]">•</span>
                        <span>{m}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              {/* Boss Tactics & Drills */}
              <div className="grid gap-4 md:grid-cols-2">
                <div className="border border-[#ffb443]/25 bg-[#14100a] p-4">
                  <div className="mb-2 flex items-center gap-1.5 font-mono text-[11px] font-semibold tracking-[0.16em] text-[#ffb443] uppercase">
                    <Target className="h-3.5 w-3.5" />
                    Boss Ace Counter-Playbook
                  </div>
                  <p className="text-xs leading-relaxed text-[#e8dcc8]">{report.bossTactics}</p>
                </div>

                <div className="border border-[#94b3d6]/25 bg-[#0c141f] p-4">
                  <div className="mb-2 font-mono text-[11px] font-semibold tracking-[0.16em] text-[#9ac2ec] uppercase">
                    Next-Sortie Drills
                  </div>
                  <ol className="space-y-1.5 text-xs leading-relaxed text-[#d4e2f0]">
                    {report.nextSortieDrills.map((d, i) => (
                      <li key={i} className="flex gap-2">
                        <span className="font-mono text-[#3ef29c]">{i + 1}.</span>
                        <span>{d}</span>
                      </li>
                    ))}
                  </ol>
                </div>
              </div>

              {/* Expandable Tactical Reasoning Trace */}
              {report.reasoningSummary && (
                <div className="border border-[#94b3d6]/20 bg-[#0a1019]">
                  <button
                    onClick={() => setShowReasoning((v) => !v)}
                    className="flex w-full cursor-pointer items-center justify-between px-4 py-2.5 font-mono text-[11px] tracking-wider text-[#9bb3cb] uppercase hover:text-white"
                  >
                    <span>View Coach Reasoning Summary</span>
                    {showReasoning ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                  </button>
                  {showReasoning && (
                    <div className="border-t border-[#94b3d6]/16 px-4 py-3 text-xs leading-relaxed whitespace-pre-wrap text-[#adc2d8]">
                      {report.reasoningSummary}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Follow-up Tactical Q&A Chat */}
          <div className="mt-5 border-t border-[#94b3d6]/18 pt-4">
            <div className="mb-2 font-mono text-[10px] tracking-[0.18em] text-[#95adc6] uppercase">
              Ask IRONWOOD a Follow-Up Tactical Question
            </div>
            <div className="mb-3 flex flex-wrap gap-2">
              {quickPrompts.map((qp) => (
                <button
                  key={qp}
                  onClick={() => setQuestion(qp)}
                  className="cursor-pointer border border-[#94b3d6]/25 bg-[#0e1622] px-2.5 py-1 text-[11px] text-[#bfd1e5] hover:border-[#3ef29c]/60 hover:text-[#3ef29c]"
                >
                  {qp}
                </button>
              ))}
            </div>

            {messages.length > 0 && (
              <div className="mb-3 space-y-2.5">
                {messages.map((m, idx) => (
                  <div
                    key={idx}
                    className={`border p-3 text-xs leading-relaxed whitespace-pre-wrap ${
                      m.role === 'user'
                        ? 'ml-auto max-w-[85%] border-[#94b3d6]/30 bg-[#131d2c] text-[#ebf2fa]'
                        : 'mr-auto max-w-[92%] border-[#3ef29c]/25 bg-[#0d1916] text-[#d5e7df]'
                    }`}
                  >
                    <div className="mb-1 font-mono text-[9px] tracking-[0.18em] uppercase opacity-70">
                      {m.role === 'user' ? 'PILOT' : 'IRONWOOD'}
                    </div>
                    {m.text}
                  </div>
                ))}
              </div>
            )}

            {chatError && (
              <div className="mb-2 text-xs text-[#ff8790]">{chatError}</div>
            )}

            <form onSubmit={askCoach} className="flex gap-2">
              <input
                type="text"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="Ask about BFM maneuvers, canyon ambushes, missile evasion..."
                className="min-w-0 flex-1 border border-[#94b3d6]/30 bg-[#0d141f] px-3.5 py-2 text-xs text-[#eef4fa] placeholder-[#6e859c] focus:border-[#3ef29c] focus:outline-none"
              />
              <button
                type="submit"
                disabled={chatLoading || !question.trim()}
                className="flex cursor-pointer items-center gap-1.5 border border-[#3ef29c]/75 bg-[#10261e] px-4 py-2 font-mono text-xs font-semibold tracking-wider text-[#dfffee] uppercase hover:bg-[#3ef29c] hover:text-[#081510] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {chatLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                Ask
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}

function StatCard({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="border border-[#94b3d6]/20 bg-[#080d14] px-3 py-2.5">
      <div className="text-[9px] tracking-[0.18em] text-[#8ca3ba] uppercase">{label}</div>
      <div className="mt-0.5 text-lg font-bold text-[#f2f6fb]">{value}</div>
      <div className="text-[9px] text-[#738ca6]">{sub}</div>
    </div>
  );
}
