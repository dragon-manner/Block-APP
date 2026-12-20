import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import { act, api, say, state } from '../api';
import { haptic } from '../bridge';
import { celebrate } from '../fx';
import { ago, cls, plural } from '../lib';
import type { Wish } from '../types';
import { Button, Count, Field, Icon, Panel, Sheet, Stepper } from './ui';

// The wish jar (server wishes.go): real things, priced in rupees, paid for by how the days go.
// Nothing here can add to the jar; it only fills from the ledger.

export const rupees = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;

const ICONS: { id: string; label: string }[] = [
  { id: 'book', label: 'Book' }, { id: 'headphones', label: 'Audio' }, { id: 'bookmark', label: 'Bookmark' },
  { id: 'bag', label: 'Shopping' }, { id: 'game', label: 'Game' }, { id: 'food', label: 'Food' },
  { id: 'shirt', label: 'Clothes' }, { id: 'travel', label: 'Trip' }, { id: 'gift', label: 'Gift' }, { id: 'star', label: 'Other' },
];

/** A glass jar, filled to `fill` (0..1) with coins. Static apart from the fill easing in. */
export function JarArt({ fill, size = 150 }: { fill: number; size?: number }) {
  const f = Math.max(0, Math.min(1, fill));
  const top = 44, bottom = 150, level = bottom - (bottom - top) * f;
  const body = 'M30 38 h60 a6 6 0 0 1 6 6 v4 q14 8 14 26 v66 a14 14 0 0 1 -14 14 h-72 a14 14 0 0 1 -14 -14 v-66 q0 -18 14 -26 v-4 a6 6 0 0 1 6 -6 z';
  // Coin edges in rows under the surface, like a pile seen through glass.
  const rows: { x: number; y: number }[] = [];
  for (let y = bottom - 6; y > level + 4; y -= 9) {
    const off = ((bottom - y) / 9) % 2 ? 8 : 0;
    for (let x = 24 + off; x < 98; x += 17) rows.push({ x, y });
  }
  return (
    <svg class="jar-art" viewBox="0 0 120 170" width={size} height={size * 170 / 120} aria-hidden="true">
      <defs>
        <clipPath id="wish-jar-clip"><path d={body} /></clipPath>
      </defs>
      <rect x="27" y="22" width="66" height="18" rx="6" fill="#8A6A3B" />
      <rect x="27" y="22" width="66" height="6" rx="3" fill="#A9844C" />
      <path d={body} fill="rgba(255,255,255,.05)" />
      <g clip-path="url(#wish-jar-clip)">
        <rect class="jar-level" x="0" y={level} width="120" height={170 - level} fill="#D9A93C" />
        <rect x="0" y={level} width="120" height="3" fill="#F2CF6B" />
        {rows.map((c, i) => <ellipse key={i} cx={c.x} cy={c.y} rx="7.5" ry="2.6" fill="none" stroke="#A97E26" stroke-width="1.2" opacity=".7" />)}
        {f > 0.02 && <ellipse cx="70" cy={level - 2} rx="8" ry="3" fill="#F2CF6B" stroke="#A97E26" stroke-width="1" />}
      </g>
      <path d={body} fill="none" stroke="rgba(255,255,255,.28)" stroke-width="2.2" />
      <path d="M24 78 q0 -10 6 -16 M22 92 v36" stroke="rgba(255,255,255,.22)" stroke-width="3" stroke-linecap="round" fill="none" />
    </svg>
  );
}

/** A small wooden chest, shut, or open with what was inside showing. */
export function ChestArt({ open, rare, size = 96 }: { open: boolean; rare?: boolean; size?: number }) {
  const band = rare ? '#E9C25B' : '#B9B2A6';
  return (
    <svg class={cls('chest-art', open && 'open')} viewBox="0 0 120 100" width={size} height={size * 100 / 120} aria-hidden="true">
      <ellipse cx="60" cy="92" rx="44" ry="5" fill="#000" opacity=".25" />
      <rect x="18" y="48" width="84" height="42" rx="6" fill="#7A4F2A" />
      <rect x="18" y="48" width="84" height="8" fill="#6A4323" />
      {open && (
        <g class="chest-loot">
          <circle cx="44" cy="46" r="8" fill="#E9C25B" stroke="#A97E26" stroke-width="1.5" />
          <circle cx="60" cy="42" r="9" fill="#F2CF6B" stroke="#A97E26" stroke-width="1.5" />
          <circle cx="76" cy="46" r="8" fill="#E9C25B" stroke="#A97E26" stroke-width="1.5" />
          {rare && <path d="M60 22 l3 6 6.5 1 -4.7 4.6 1.1 6.4 -5.9 -3.1 -5.9 3.1 1.1 -6.4 -4.7 -4.6 6.5 -1z" fill="#FFF1B8" />}
        </g>
      )}
      <g class="chest-lid">
        {open
          ? <path d="M22 44 L30 14 h60 l8 30 z" fill="#8B5A2F" stroke="#6A4323" stroke-width="2" />
          : <path d="M18 50 v-12 a22 18 0 0 1 22 -18 h40 a22 18 0 0 1 22 18 v12 z" fill="#8B5A2F" />}
      </g>
      <rect x="18" y="62" width="84" height="5" fill={band} opacity=".85" />
      <rect x="53" y={open ? 56 : 44} width="14" height="17" rx="3" fill={band} />
      <circle cx="60" cy={open ? 64 : 52} r="2.4" fill="#5A3A1E" />
    </svg>
  );
}

/** The jar on top of Rewards: what's in it and what it's for next. */
export function WishJar({ onAdd, children }: { onAdd: () => void; children?: ComponentChildren }) {
  const s = state.value!;
  const jar = s.wallet.jar ?? 0;
  const open = (s.wishes ?? []).filter((w) => !w.earned);
  const next = open.find((w) => !w.ready) ?? open[0];
  const ready = open.filter((w) => w.ready);
  const fill = next ? jar / next.price : jar > 0 ? 1 : 0;
  return (
    <section class="panel jar-hero">
      <JarArt fill={fill} size={innerWidth < 520 ? 84 : 112} />
      <div style={{ minWidth: 0 }}>
        <div class="row between"><span class="eyebrow">Wish jar</span><Button small kind="ghost" icon="plus" onClick={onAdd}>Add a wish</Button></div>
        <div class="jar-amount"><Count value={jar} format={rupees} /></div>
        {ready.length > 0 ? (
          <p><b class="good">{ready.length === 1 ? `${ready[0].title} is yours to claim.` : `${ready.length} wishes are ready to claim.`}</b> You earned {ready.length === 1 ? 'it' : 'them'}.</p>
        ) : next ? (
          <p><b>{rupees(Math.max(0, next.price - jar))}</b> to go for <b>{next.title}</b>{next.needStreak > s.wallet.streak ? <>, and a {next.needStreak}-day streak</> : null}.</p>
        ) : (
          <p>Add something you want to buy. Good days fill the jar, and when it covers the price, it's yours.</p>
        )}
      </div>
      {children && <div class="jar-list">{children}</div>}
    </section>
  );
}

function WishRow({ w, first, last, onEdit, onClaim }: { w: Wish; first: boolean; last: boolean; onEdit: (w: Wish) => void; onClaim: (w: Wish) => void }) {
  const s = state.value!;
  const pct = Math.min(100, (w.saved / w.price) * 100);
  const move = async (dir: number) => {
    haptic('tick');
    await act(() => api('PATCH', `/wishes/${w.id}`, { move: dir }));
  };
  return (
    <div class={cls('wish', w.ready && 'ready')}>
      <span class="wish-icon"><Icon name={w.icon} size={22} /></span>
      <div class="grow" style={{ minWidth: 0 }}>
        <div class="wish-top">
          <b>{w.title}</b>
          <span class="wish-price">{rupees(w.price)}</span>
        </div>
        <div class="meter"><div class="meter-fill" style={{ width: `${pct}%`, background: w.ready ? 'var(--good)' : 'var(--gold)' }} /></div>
        <div class="wish-needs">
          <span class={cls(w.saved >= w.price && 'met')}><Icon name={w.saved >= w.price ? 'check' : 'jar'} size={12} />{w.saved >= w.price ? 'Paid for' : `${rupees(w.saved)} saved`}</span>
          {w.needStreak > 0 && <span class={cls(s.wallet.streak >= w.needStreak && 'met')}><Icon name={s.wallet.streak >= w.needStreak ? 'check' : 'flame'} size={12} />{w.needStreak}-day streak{s.wallet.streak < w.needStreak ? ` (${s.wallet.streak} now)` : ''}</span>}
          {w.needLevel > 0 && <span class={cls(s.wallet.level >= w.needLevel && 'met')}><Icon name={s.wallet.level >= w.needLevel ? 'check' : 'rewards'} size={12} />Level {w.needLevel}</span>}
        </div>
      </div>
      <div class="wish-actions">
        {w.ready ? <Button small icon="gift" onClick={() => onClaim(w)}>Claim</Button> : (
          <>
            <button class="icon-btn subtle" disabled={first} onClick={() => move(-1)} aria-label="Fill this one sooner"><Icon name="up" size={16} /></button>
            <button class="icon-btn subtle" disabled={last} onClick={() => move(1)} aria-label="Fill this one later"><Icon name="down" size={16} /></button>
          </>
        )}
        <button class="icon-btn subtle" onClick={() => onEdit(w)} aria-label="Edit"><Icon name="edit" size={16} /></button>
      </div>
    </div>
  );
}

/** Add or edit a wish. Editing can only make it harder (the server refuses the rest). */
export function WishSheet({ open, wish, onClose }: { open: boolean; wish: Wish | null; onClose: () => void }) {
  const [title, setTitle] = useState('');
  const [price, setPrice] = useState(500);
  const [icon, setIcon] = useState('gift');
  const [streak, setStreak] = useState(5);
  const [level, setLevel] = useState(0);
  const [seen, setSeen] = useState<Wish | null | undefined>(undefined);
  if (open && seen !== wish) {
    setSeen(wish);
    setTitle(wish?.title ?? '');
    setPrice(wish?.price ?? 500);
    setIcon(wish?.icon ?? 'gift');
    setStreak(wish?.needStreak ?? 5);
    setLevel(wish?.needLevel ?? 0);
  }
  if (!open && seen !== undefined) setSeen(undefined);
  // A suggestion only: a day of streak per ₹100, so the big ones need a good run, not a good day.
  const suggest = Math.min(30, Math.round(price / 100));
  const save = async () => {
    const body = { title, price, icon, needStreak: streak, needLevel: level };
    const ok = await act(() => (wish ? api('PATCH', `/wishes/${wish.id}`, body) : api('POST', '/wishes', body)), wish ? 'Wish updated' : `${title} is on the list`);
    if (ok) { haptic('success'); onClose(); }
  };
  const remove = async () => {
    if (!wish) return;
    if (await act(() => api('DELETE', `/wishes/${wish.id}`), 'Wish removed')) onClose();
  };
  return (
    <Sheet open={open} onClose={onClose} title={wish ? 'Edit wish' : 'Add a wish'}>
      <div class="stack">
        <Field label="What do you want?">
          <input value={title} maxLength={80} placeholder="The Lord of the Rings + The Hobbit" onInput={(e) => setTitle((e.target as HTMLInputElement).value)} />
        </Field>
        <Field label="What it costs" hint={wish ? "A wish can get dearer, never cheaper." : undefined}>
          <div class="rupee-input"><span>₹</span><input type="number" inputMode="numeric" min={wish?.price ?? 10} step={10} value={price} onInput={(e) => setPrice(Math.max(0, Number((e.target as HTMLInputElement).value) || 0))} /></div>
        </Field>
        <Field label="Kind">
          <div class="wish-icons">
            {ICONS.map((x) => (
              <button key={x.id} class={cls('wish-icon-pick', icon === x.id && 'on')} onClick={() => { setIcon(x.id); haptic('tick'); }} aria-label={x.label} aria-pressed={icon === x.id}>
                <Icon name={x.id} size={20} />
              </button>
            ))}
          </div>
        </Field>
        <Field label="Also needs a streak of" hint={<>Clean days in a row when you claim it. {streak !== suggest && <button class="link small" onClick={() => setStreak(suggest)}>Suggested for {rupees(price)}: {plural(suggest, 'day')}</button>}</>}>
          <Stepper value={streak} onChange={setStreak} min={wish?.needStreak ?? 0} max={60} suffix=" days" />
        </Field>
        <Field label="And level" hint="0 for none.">
          <Stepper value={level} onChange={setLevel} min={wish?.needLevel ?? 0} max={60} />
        </Field>
        <Button disabled={!title.trim() || price < (wish?.price ?? 10)} onClick={save}>{wish ? 'Save' : 'Add to the list'}</Button>
        {wish && <Button kind="quiet" icon="trash" onClick={remove}>Remove from the list</Button>}
      </div>
    </Sheet>
  );
}

/** The wish list, the earned shelf, and the claim moment. */
export function WishList({ onAdd, onEdit, bare }: { onAdd: () => void; onEdit: (w: Wish) => void; bare?: boolean }) {
  const s = state.value!;
  const all = s.wishes ?? [];
  const open = all.filter((w) => !w.earned);
  const earned = all.filter((w) => w.earned);
  const [won, setWon] = useState<Wish | null>(null);
  const claim = async (w: Wish) => {
    if (await act(() => api('POST', `/wishes/${w.id}/claim`))) {
      celebrate({ big: true });
      setWon(w);
    }
  };
  if (bare && !all.length) return null;
  const body = (
    <>
      {open.length === 0 && !bare && <p class="muted">Nothing on the list yet. Add what you want to buy, a book, a headphone case, and earn it.</p>}
      <div class="wish-list">
        {open.map((w, i) => <WishRow key={w.id} w={w} first={i === 0} last={i === open.length - 1} onEdit={onEdit} onClaim={claim} />)}
      </div>
      {open.length > 1 && <p class="muted small mt-s">The jar fills from the top. Use the arrows to choose what comes first.</p>}
      {earned.length > 0 && (
        <>
          <div class="sub-head">Earned</div>
          <div class="earned-shelf">
            {earned.map((w) => (
              <div key={w.id} class="earned-wish">
                <span class="wish-icon won"><Icon name={w.icon} size={20} /></span>
                <span style={{ minWidth: 0 }}><b>{w.title}</b><span class="muted small block">{rupees(w.price)} · {ago(w.earned)}</span></span>
              </div>
            ))}
          </div>
        </>
      )}
      <Sheet open={!!won} onClose={() => setWon(null)} title="">
        {won && (
          <div class="wish-won">
            <span class="wish-won-icon" aria-hidden="true"><Icon name={won.icon} size={52} /></span>
            <span class="eyebrow">You earned it</span>
            <h2>{won.title}</h2>
            <p class="muted">{rupees(won.price)} of focus, finished work and clean days{won.needStreak ? `, and a ${won.needStreak}-day streak` : ''}. Go get it.</p>
            <Button onClick={() => setWon(null)}>Done</Button>
          </div>
        )}
      </Sheet>
    </>
  );
  // Bare: inside the jar's own card (Rewards). Not a component made per render: a wrapper
  // defined here would be a new type every time and remount the claim sheet under the user.
  return bare ? body : <Panel title="Wishes" action={<Button small kind="ghost" icon="plus" onClick={onAdd}>Add</Button>}>{body}</Panel>;
}

/** The daily chest: shut until the day's focus goal is met, then one seeded surprise. */
export function ChestCard({ bare }: { bare?: boolean }) {
  const s = state.value!;
  const c = s.chest;
  const [got, setGot] = useState<{ coins: number; jar: number; breaks: number; rare: boolean } | null>(null);
  if (!c) return null;
  const opened = c.opened || !!got;
  const loot = got ?? c;
  const openIt = async () => {
    const r = await act(() => api('POST', '/chest'));
    if (r) {
      celebrate();
      setGot(r);
      say(`${r.rare ? 'A rare chest! ' : ''}+${r.coins} coins, +${rupees(r.jar)} in the jar${r.breaks ? `, +${r.breaks} min free` : ''}`, 'good');
    }
  };
  if (bare) {
    return (
      <div class={cls('chest-row', c.ready && !opened && 'ready')}>
        <ChestArt open={opened} rare={opened && loot.rare} size={58} />
        <div class="grow" style={{ minWidth: 0 }}>
          <b>Daily chest</b>
          <span class="muted small block">
            {opened ? <>Inside: +{loot.coins} coins, +{rupees(loot.jar)}{loot.breaks > 0 ? `, +${loot.breaks} min` : ''}. A new one tomorrow.</>
              : c.ready ? 'Goal met. Open it!' : `Opens when you hit today's focus goal: ${plural(c.need, 'minute')} to go.`}
          </span>
        </div>
        {!opened && <Button small kind={c.ready ? 'primary' : 'ghost'} icon="chest" disabled={!c.ready} onClick={openIt}>Open</Button>}
      </div>
    );
  }
  return (
    <Panel title="Daily chest" action={<span class="muted small">{opened ? 'Opened today' : 'Hit the focus goal'}</span>}>
      <div class="chest">
        <ChestArt open={opened} rare={opened && loot.rare} />
        <div class="grow" style={{ minWidth: 0 }}>
          {opened ? (
            <>
              <p><b>{loot.rare ? 'A rare one.' : 'Inside:'}</b></p>
              <div class="payout left">
                <span class="tag good"><Icon name="coin" size={12} /> +{loot.coins}</span>
                <span class="tag good"><Icon name="jar" size={12} /> +{rupees(loot.jar)}</span>
                {loot.breaks > 0 && <span class="tag good"><Icon name="coffee" size={12} /> +{loot.breaks} min</span>}
              </div>
              <p class="muted small mt-s">A new chest tomorrow, when you hit the goal again.</p>
            </>
          ) : c.ready ? (
            <>
              <p><b>Goal met. It's unlocked.</b> Coins, rupees for the jar, maybe free time. One day in eight it's a big one.</p>
              <Button class="mt-s" icon="chest" onClick={openIt}>Open it</Button>
            </>
          ) : (
            <p><b>{plural(c.need, 'focused minute')} to go.</b> Hit today's focus goal and it opens: coins, rupees for the jar, maybe free time.</p>
          )}
        </div>
      </div>
    </Panel>
  );
}
