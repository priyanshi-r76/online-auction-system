import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './style.css';

const CATEGORIES = ['Antiques', 'Furniture', 'Books', 'Electronics', 'Other'];
const rupees = paise => '₹' + (paise / 100).toLocaleString('en-IN');

async function api(path, body) {
  const res = await fetch('/api' + path, body && { method: 'POST', body: JSON.stringify(body),
    headers: { 'content-type': 'application/json', 'x-requested-with': 'auction' } });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error);
  return data;
}

function timeLeft(ends, now) {
  const s = Math.max(0, Math.floor((ends - now) / 1000));
  return s ? `${Math.floor(s / 3600)}h ${Math.floor(s / 60) % 60}m ${s % 60}s left` : 'Ended';
}

function App() {
  const [page, setPage] = useState(location.hash.slice(1) || 'home');
  const [user, setUser] = useState(null);
  const [items, setItems] = useState([]);
  const [message, setMessage] = useState('');
  const [now, setNow] = useState(Date.now());
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('All');

  const load = () => Promise.all([api('/me'), api('/auctions')])
    .then(([me, list]) => { setUser(me); setItems(list); })
    .catch(() => setMessage('Cannot reach the server.'));

  useEffect(() => {
    load();
    const hash = () => { setPage(location.hash.slice(1) || 'home'); setMessage(''); };
    addEventListener('hashchange', hash);
    const tick = setInterval(() => setNow(Date.now()), 1000);
    const poll = setInterval(load, 5000);
    return () => { removeEventListener('hashchange', hash); clearInterval(tick); clearInterval(poll); };
  }, []);

  const go = to => { location.hash = to; };

  const checkLog = async () => {
    try {
      const r = await api('/log/verify');
      setMessage(r.ok ? `Bid log intact: ${r.count} bid(s) checked.` : `Warning: the log was altered at bid #${r.brokenAt}.`);
      scrollTo(0, 0);
    } catch { setMessage('Could not check the log.'); }
  };

  // Every form goes through here so errors are always shown.
  const submit = (path, build, next) => async e => {
    e.preventDefault();
    const form = e.target;
    try {
      await api(path, build(Object.fromEntries(new FormData(form))));
      form.reset();
      await load();
      if (next) go(next); else setMessage('Done.');
    } catch (err) { setMessage(err.message); }
  };

  const Card = a => (
    <article key={a.id}>
      <small>{a.category} · {timeLeft(a.ends, now)}</small>
      <h3>{a.title}</h3>
      <b className="price">{rupees(a.price)}</b>
      <button onClick={() => go('item-' + a.id)}>{a.ends > now ? 'View and bid' : 'View result'}</button>
    </article>
  );
  const grid = (list, empty) => <div className="grid">{list.length ? list.map(Card) : <p>{empty}</p>}</div>;

  const shown = items.filter(a => a.title.toLowerCase().includes(search.toLowerCase())
    && (category === 'All' || a.category === category));
  const item = items.find(a => 'item-' + a.id === page);
  const status = a => a.ends > now ? (a.leading ? 'You are leading' : a.bid ? 'You are outbid' : 'Open for bids')
    : !a.reserveMet ? 'Ended without a sale' : a.leading ? 'You won' : 'Sold';

  let body;
  if (item) body = (
    <section className="panel">
      <small>{item.category} · {timeLeft(item.ends, now)}</small>
      <h1>{item.title}</h1>
      <b className="price">{rupees(item.price)}</b>
      <p className="status">{status(item)}{item.reserveMet ? '' : ' · reserve not met'}</p>
      {item.ends <= now || item.mine ? <p>{item.mine ? 'This is your listing.' : 'Bidding is closed.'}</p>
        : !user ? <button onClick={() => go('login')}>Log in to bid</button>
        : <form onSubmit={submit(`/auctions/${item.id}/bids`, f => ({ max: Math.round(f.max * 100) }))}>
            <label>Your private maximum (₹)<input name="max" type="number" step="0.01" min="1" required /></label>
            <button>Place automatic bid</button>
          </form>}
      <p><button type="button" onClick={checkLog}>Check bid log integrity</button></p>
    </section>
  );
  else if (page === 'login' || page === 'register') body = (
    <form className="panel" key={page} onSubmit={submit('/' + page, f => f, 'account')}>
      <h1>{page === 'login' ? 'Welcome back' : 'Create your account'}</h1>
      {page === 'register' && <label>Name<input name="name" required /></label>}
      <label>Email<input name="email" type="email" required /></label>
      <label>Password<input name="password" type="password" minLength="8" required /></label>
      <button>{page === 'login' ? 'Log in' : 'Register'}</button>
    </form>
  );
  else if (page === 'sell') body = !user ? <p>Please <a href="#login">log in</a> to sell.</p> : (
    <form className="panel" onSubmit={submit('/auctions', f => ({ title: f.title, category: f.category,
      start: Math.round(f.start * 100), step: Math.round(f.step * 100),
      reserve: Math.round((f.reserve || 0) * 100), hours: Number(f.hours) }), 'account')}>
      <h1>Sell an item</h1>
      <label>Title<input name="title" maxLength="100" required /></label>
      <label>Category<select name="category">{CATEGORIES.map(c => <option key={c}>{c}</option>)}</select></label>
      <label>Starting price (₹)<input name="start" type="number" min="1" required /></label>
      <label>Bid step (₹)<input name="step" type="number" min="1" defaultValue="100" required /></label>
      <label>Reserve price (₹, optional)<input name="reserve" type="number" min="0" /></label>
      <label>Duration in hours<input name="hours" type="number" min="0.1" max="168" step="0.1" defaultValue="24" required /></label>
      <button>Start auction</button>
    </form>
  );
  else if (page === 'account') body = !user ? <p>Please <a href="#login">log in</a>.</p> : (
    <>
      <h1>{user.name}’s dashboard</h1>
      <h2>My bids</h2>{grid(items.filter(a => a.bid), 'You have not bid yet.')}
      <h2>My listings</h2>{grid(items.filter(a => a.mine), 'You are not selling anything yet.')}
    </>
  );
  else body = (
    <>
      {page === 'home' && <header className="hero">
        <h1>Bid fairly. Win happily.</h1>
        <p>Set your maximum once and we bid for you.</p>
        <button onClick={() => go('auctions')}>Browse auctions</button>
      </header>}
      <div className="filters">
        <input aria-label="Search" placeholder="Search auctions" value={search} onChange={e => setSearch(e.target.value)} />
        <select aria-label="Category" value={category} onChange={e => setCategory(e.target.value)}>
          {['All', ...CATEGORIES].map(c => <option key={c}>{c}</option>)}
        </select>
      </div>
      <h2>{page === 'home' ? 'Live auctions' : 'All auctions'}</h2>
      {grid(page === 'home' ? shown.filter(a => a.ends > now).slice(0, 8) : shown, 'No auctions match. Try selling something!')}
      {page === 'home' && <>
        <h2>Questions before you bid</h2>
        <details><summary>How does automatic bidding work?</summary><p>You set a private maximum. We raise your bid only as far as needed.</p></details>
        <details><summary>What is a reserve price?</summary><p>The lowest price the seller will accept.</p></details>
      </>}
    </>
  );

  return (
    <>
      <nav>
        <a className="brand" href="#home">AuctionPulse</a>
        <a href="#home">Home</a><a href="#auctions">Auctions</a><a href="#sell">Sell</a>
        <span />
        {user ? <><a href="#account">My account</a>
          <button onClick={async () => { try { await api('/logout', {}); await load(); go('home'); } catch (e) { setMessage(e.message); } }}>Log out</button></>
          : <><a href="#login">Log in</a><a href="#register">Register</a></>}
      </nav>
      <main>{message && <p className="status" role="status">{message}</p>}{body}</main>
    </>
  );
}

createRoot(document.getElementById('root')).render(<App />);
