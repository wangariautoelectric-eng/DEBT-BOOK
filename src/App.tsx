import { useEffect, useMemo, useState } from 'react'
import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js'
import { jsPDF } from 'jspdf'
import {
  ArrowDownLeft, ArrowUpRight, Plus, Search, LogOut, FileDown, X,
  Clock3, Wallet, Users, RefreshCw, DollarSign, Sun, Moon, Pencil,
  Trash2, ArrowLeft, Store, ChevronDown, ChevronRight, Ban, RotateCcw, History
} from 'lucide-react'

type Party = { id:string; owner_id:string; name:string; phone:string|null; direction:'owed_to_me'|'i_owe'; notes:string|null; created_at:string }
type Tx = {
  id:string; party_id:string; owner_id:string; kind:'debt'|'payment';
  amount:number; description:string; occurred_at:string; created_at:string;
  status?: 'active'|'cancelled'|null; cancelled_at?: string|null
}
type OrderLine = { id:string; partName:string; qty:number; unitPrice:number }

const DEFAULT_SHOP_NAME = 'Wangari Auto Electric Spares'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined
const supabase: SupabaseClient | null = url && key ? createClient(url,key) : null
const money = (n:number) => new Intl.NumberFormat('en-KE',{style:'currency',currency:'KES',maximumFractionDigits:2}).format(n)
const dateTime = (s:string) => new Intl.DateTimeFormat('en-KE',{dateStyle:'medium',timeStyle:'short',timeZone:'Africa/Nairobi'}).format(new Date(s))

function toLocalInputValue(iso?: string): string {
  const d = iso ? new Date(iso) : new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function isTxCancelled(tx: Tx): boolean {
  return tx.status === 'cancelled' || /\[CANCELLED\]/i.test(tx.description)
}

export default function App(){
  const [theme, setTheme] = useState<'light'|'dark'>(() => {
    const saved = localStorage.getItem('debtbook-theme')
    return saved === 'dark' ? 'dark' : 'light'
  })
  const [showCleared, setShowCleared] = useState<boolean>(() => {
    const saved = localStorage.getItem('debtbook-show-cleared')
    return saved !== 'false'
  })
  const [shopName, setShopName] = useState<string>(() => {
    return localStorage.getItem('debtbook-shop-name') || DEFAULT_SHOP_NAME
  })
  const [shopDraft, setShopDraft] = useState<string>(() => {
    return localStorage.getItem('debtbook-shop-name') || DEFAULT_SHOP_NAME
  })
  const [savedParts, setSavedParts] = useState<string[]>(() => {
    try {
      const parsed = JSON.parse(localStorage.getItem('debtbook-parts') || '[]')
      return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : []
    } catch {
      return []
    }
  })

  const [user,setUser]=useState<User|null>(null), [sessionReady,setSessionReady]=useState(false)
  const [parties,setParties]=useState<Party[]>([]), [txs,setTxs]=useState<Tx[]>([])
  const [viewer,setViewer]=useState(false)
  const [tab,setTab]=useState<'all'|'owed_to_me'|'i_owe'|'profile'>('all')
  const [search,setSearch]=useState(''), [selected,setSelected]=useState<string|null>(null)
  const [accountsOpen, setAccountsOpen] = useState(true)
  const [historyOpen, setHistoryOpen] = useState(true)
  const [pressingPartyId, setPressingPartyId] = useState<string | null>(null)
  const [longPressTimer, setLongPressTimer] = useState<number | null>(null)
  const [suppressClickId, setSuppressClickId] = useState<string | null>(null)
  const [modal,setModal]=useState<'party'|'edit_party'|'debt'|'payment'|'edit_tx'|'share'|null>(null)
  const [entryMode, setEntryMode] = useState<'parts'|'manual'>('parts')
  const [partName, setPartName] = useState('')
  const [partSuggestOpen, setPartSuggestOpen] = useState(false)
  const [profileSuggestOpen, setProfileSuggestOpen] = useState(false)
  const [qty, setQty] = useState('1')
  const [unitPrice, setUnitPrice] = useState('')
  const [orderItems, setOrderItems] = useState<OrderLine[]>([])
  const [editingTx, setEditingTx] = useState<Tx|null>(null)
  const [keepHistory, setKeepHistory] = useState(true)
  const [busy,setBusy]=useState(false), [error,setError]=useState('')
  const [email,setEmail]=useState(''), [password,setPassword]=useState(''), [authMode,setAuthMode]=useState<'signin'|'signup'>('signin')
  const [partyName,setPartyName]=useState(''), [phone,setPhone]=useState(''), [direction,setDirection]=useState<'owed_to_me'|'i_owe'>('owed_to_me'), [partyNotes,setPartyNotes]=useState('')
  const [amount,setAmount]=useState(''), [description,setDescription]=useState(''), [txDate,setTxDate]=useState(() => toLocalInputValue())
  const [toast,setToast]=useState('')

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme)
    localStorage.setItem('debtbook-theme', theme)
    const meta = document.querySelector('meta[name="theme-color"]')
    if (meta) meta.setAttribute('content', theme === 'dark' ? '#000000' : '#f8fafc')
  }, [theme])

  useEffect(() => {
    localStorage.setItem('debtbook-show-cleared', String(showCleared))
  }, [showCleared])

  useEffect(() => {
    localStorage.setItem('debtbook-parts', JSON.stringify(savedParts.slice(0, 40)))
  }, [savedParts])

  function rememberPartName(name: string) {
    const clean = name.trim()
    if (!clean) return
    setSavedParts(prev => [clean, ...prev.filter(p => p.toLowerCase() !== clean.toLowerCase())].slice(0, 40))
  }

  function addPartToOrder() {
    const name = partName.trim() || 'Spare part'
    const q = Number(qty)
    const u = Number(unitPrice)
    if (!Number.isFinite(q) || q <= 0 || !Number.isFinite(u) || u <= 0) {
      setError('Enter a valid quantity and unit price to add an item.')
      return
    }
    setError('')
    const nextItems: OrderLine[] = [
      ...orderItems,
      { id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, partName: name, qty: q, unitPrice: u }
    ]
    setOrderItems(nextItems)
    rememberPartName(name)
    setPartName('')
    setPartSuggestOpen(false)
    setQty('1')
    setUnitPrice('')
    const total = nextItems.reduce((sum, item) => sum + item.qty * item.unitPrice, 0)
    setAmount(String(total))
    setDescription(nextItems.map(item => `${item.partName} · ${item.qty} pcs @ ${money(item.unitPrice)}`).join('; '))
  }

  function removeOrderItem(id: string) {
    const remaining = orderItems.filter(x => x.id !== id)
    setOrderItems(remaining)
    const total = remaining.reduce((sum, item) => sum + item.qty * item.unitPrice, 0)
    setAmount(total > 0 ? String(total) : '')
    setDescription(remaining.map(item => `${item.partName} · ${item.qty} pcs @ ${money(item.unitPrice)}`).join('; '))
  }

  useEffect(() => {
    if (modal !== 'debt' || entryMode !== 'parts') return
    if (orderItems.length > 0) {
      const total = orderItems.reduce((sum, item) => sum + item.qty * item.unitPrice, 0)
      setAmount(String(total))
      setDescription(orderItems.map(item => `${item.partName} · ${item.qty} pcs @ ${money(item.unitPrice)}`).join('; '))
      return
    }
    const q = Number(qty)
    const u = Number(unitPrice)
    if (Number.isFinite(q) && q > 0 && Number.isFinite(u) && u > 0) {
      const total = q * u
      setAmount(String(total))
      const base = partName.trim() || 'Spare part'
      setDescription(`${base} · ${q} pcs @ ${money(u)}`)
    }
  }, [modal, entryMode, partName, qty, unitPrice, orderItems])

  function saveShopName() {
    const clean = shopDraft.trim() || DEFAULT_SHOP_NAME
    setShopName(clean)
    setShopDraft(clean)
    localStorage.setItem('debtbook-shop-name', clean)
    notify('Shop name updated')
  }

  const notify=(s:string)=>{setToast(s);window.setTimeout(()=>setToast(''),3000)}
    async function load(u= user){
    if(!supabase||!u)return
    const {data:p,error:pe}=await supabase.from('debt_parties').select('*').order('created_at',{ascending:false})
    if(pe){setError(pe.message);return}
    const {data:t,error:te}=await supabase.from('debt_transactions').select('*').order('occurred_at',{ascending:true})
    if(te){setError(te.message);return}
    const loadedTxs = (t||[]) as Tx[]
    setParties((p||[]) as Party[])
    setTxs(loadedTxs)
    const extracted = loadedTxs
      .flatMap(tx => tx.description.split(';'))
      .map(chunk => chunk.split('·')[0].trim())
      .filter(name => name.length > 1 && name.length <= 50 && !/payment|purchase|items/i.test(name))
    if (extracted.length > 0) {
      setSavedParts(prev => {
        const merged = [...prev]
        for (const item of extracted) {
          if (!merged.some(existing => existing.toLowerCase() === item.toLowerCase())) merged.push(item)
        }
        return merged.slice(0, 40)
      })
    }
    await supabase.from('debt_viewers').select('id').limit(1)
    const owns=(p||[]).some((x:any)=>x.owner_id===u.id)
    setViewer(!owns && (p||[]).length>0)
  }

  useEffect(()=>{if(!supabase){setSessionReady(true);return}
    supabase.auth.getSession().then(({data})=>{setUser(data.session?.user??null);setSessionReady(true);if(data.session?.user)load(data.session.user)})
    const {data:{subscription}}=supabase.auth.onAuthStateChange((_e,s)=>{setUser(s?.user??null);if(s?.user)load(s.user);else{setParties([]);setTxs([])}})
    return ()=>subscription.unsubscribe()
  },[])

  const balances=useMemo(()=>Object.fromEntries(parties.map(p=>[
    p.id,
    txs
      .filter(t=>t.party_id===p.id && !isTxCancelled(t))
      .reduce((v,t)=>v+(t.kind==='debt'?Number(t.amount):-Number(t.amount)),0)
  ])),[parties,txs])

  const settledTotals=useMemo(()=>Object.fromEntries(parties.map(p=>{
    const partyTxs = txs.filter(t=>t.party_id===p.id && !isTxCancelled(t))
    const totalPayments = partyTxs.filter(t=>t.kind==='payment').reduce((v,t)=>v+Number(t.amount),0)
    const totalDebts = partyTxs.filter(t=>t.kind==='debt').reduce((v,t)=>v+Number(t.amount),0)
    return [p.id, totalPayments > 0 ? totalPayments : totalDebts]
  })),[parties,txs])

  const savedProfiles = useMemo(() => {
    const map = new Map<string, Party>()
    for (const p of parties) {
      const keyStr = `${p.name.trim().toLowerCase()}|${(p.phone || '').trim()}`
      if (!map.has(keyStr)) map.set(keyStr, p)
    }
    return Array.from(map.values())
  }, [parties])

  const profileSuggestions = useMemo(() => {
    const q = partyName.trim().toLowerCase()
    if (!q) return savedProfiles.slice(0, 8)
    return savedProfiles.filter(sp => `${sp.name} ${sp.phone || ''}`.toLowerCase().includes(q)).slice(0, 8)
  }, [savedProfiles, partyName])

  const partSuggestions = useMemo(() => {
    const q = partName.trim().toLowerCase()
    if (!q) return savedParts.slice(0, 8)
    return savedParts.filter(name => name.toLowerCase().includes(q)).slice(0, 8)
  }, [savedParts, partName])

  const totals=useMemo(()=>parties.reduce((a,p)=>{const b=Number(balances[p.id]||0);if(p.direction==='owed_to_me')a.in+=b;else a.out+=b;return a},{in:0,out:0}),[parties,balances])

  const filtered=parties.filter(p=>{
    const matchesTab = tab==='all' || p.direction===tab
    const matchesSearch = (`${p.name} ${p.phone||''}`).toLowerCase().includes(search.toLowerCase())
    const b = Number(balances[p.id]||0)
    const hasActiveTx = txs.some(t=>t.party_id===p.id && !isTxCancelled(t))
    const matchesCleared = showCleared || b > 0 || !hasActiveTx
    return matchesTab && matchesSearch && matchesCleared
  })

  const active=parties.find(p=>p.id===selected)||null
  const activeTx=active?txs.filter(t=>t.party_id===active.id):[]
  const activeNonCancelledTx = activeTx.filter(t => !isTxCancelled(t))
  const activeBalance=active?Number(balances[active.id]||0):0
  const activeSettled=active?Number(settledTotals[active.id]||0):0
  const tabCount = parties.filter(p => tab === 'all' || p.direction === tab).length

  function openNewParty() {
    setPartyName('')
    setPhone('')
    setPartyNotes('')
    setDirection(tab==='i_owe'?'i_owe':'owed_to_me')
    setProfileSuggestOpen(false)
    setError('')
    setModal('party')
  }

  function openEditParty(p: Party) {
    setPartyName(p.name)
    setPhone(p.phone || '')
    setPartyNotes(p.notes || '')
    setDirection(p.direction)
    setProfileSuggestOpen(false)
    setError('')
    setModal('edit_party')
  }

  function openNewTx(kind: 'debt' | 'payment') {
    setEditingTx(null)
    setAmount('')
    setDescription('')
    setPartName('')
    setPartSuggestOpen(false)
    setQty('1')
    setUnitPrice('')
    setOrderItems([])
    setEntryMode(kind === 'debt' ? 'parts' : 'manual')
    setTxDate(toLocalInputValue())
    setError('')
    setModal(kind)
  }

  function openEditTx(tx: Tx) {
    setEditingTx(tx)
    setAmount(String(tx.amount))
    setDescription(tx.description)
    setTxDate(toLocalInputValue(tx.occurred_at))
    setKeepHistory(true)
    setError('')
    setModal('edit_tx')
  }

  function applySavedProfile(profile: Party) {
    setPartyName(profile.name)
    setPhone(profile.phone || '')
    setDirection(profile.direction)
    if (profile.notes) setPartyNotes(profile.notes)
    setProfileSuggestOpen(false)
  }

  async function signIn(e:React.FormEvent){e.preventDefault();if(!supabase)return;setBusy(true);setError('');const fn=authMode==='signin'?supabase.auth.signInWithPassword({email,password}):supabase.auth.signUp({email,password});const {error}=await fn;if(error)setError(error.message);else notify(authMode==='signin'?'Signed in':'Account created. Check your email if confirmation is enabled.');setBusy(false)}
  async function signOut(){await supabase?.auth.signOut();setUser(null);setTab('all')}

  async function createParty(e:React.FormEvent){
    e.preventDefault();if(!supabase||!user)return;setBusy(true);setError('')
    const {data,error}=await supabase.from('debt_parties').insert({
      owner_id:user.id,
      name:partyName.trim(),
      phone:phone.trim()||null,
      direction,
      notes:partyNotes.trim()||null
    }).select().single()
    if(error)setError(error.message)
    else{setParties([data as Party,...parties]);setSelected(data.id);setModal(null);setPartyName('');setPhone('');setPartyNotes('');notify('Account created')}
    setBusy(false)
  }

  async function savePartyEdit(e:React.FormEvent){
    e.preventDefault();if(!supabase||!user||!active)return;setBusy(true);setError('')
    const {data,error}=await supabase.from('debt_parties').update({
      name:partyName.trim(),
      phone:phone.trim()||null,
      direction,
      notes:partyNotes.trim()||null
    }).eq('id',active.id).select().single()
    if(error)setError(error.message)
    else{setParties(parties.map(p=>p.id===active.id?(data as Party):p));setModal(null);notify('Account updated')}
    setBusy(false)
  }

  async function deleteParty(party: Party) {
    if (!supabase || viewer) return
    const ok = window.confirm(`Delete account "${party.name}" and all its transactions? This cannot be undone.`)
    if (!ok) return
    setBusy(true); setError('')
    const { error: txErr } = await supabase.from('debt_transactions').delete().eq('party_id', party.id)
    if (txErr) { setError(txErr.message); setBusy(false); return }
    const { error: partyErr } = await supabase.from('debt_parties').delete().eq('id', party.id)
    if (partyErr) setError(partyErr.message)
    else {
      setParties(prev => prev.filter(p => p.id !== party.id))
      setTxs(prev => prev.filter(t => t.party_id !== party.id))
      if (selected === party.id) setSelected(null)
      notify(`Deleted ${party.name}`)
    }
    setBusy(false)
  }

  function startPartyPress(party: Party) {
    if (viewer) return
    if (longPressTimer) window.clearTimeout(longPressTimer)
    setPressingPartyId(party.id)
    const timer = window.setTimeout(() => {
      setSuppressClickId(party.id)
      setPressingPartyId(null)
      void deleteParty(party)
    }, 550)
    setLongPressTimer(timer)
  }

  function cancelPartyPress() {
    if (longPressTimer) {
      window.clearTimeout(longPressTimer)
      setLongPressTimer(null)
    }
    setPressingPartyId(null)
  }

  async function saveTransaction(e:React.FormEvent){
    e.preventDefault()
    if(!supabase||!user||!active)return
    const isoDate = txDate ? new Date(txDate).toISOString() : new Date().toISOString()

    if (modal === 'edit_tx' && editingTx) {
      const value=Number(amount)
      if(!Number.isFinite(value)||value<=0){setError('Enter an amount greater than zero.');return}
      setBusy(true);setError('')
      let nextDesc = description.trim() || editingTx.description
      const oldAmount = Number(editingTx.amount)
      const oldDateStr = toLocalInputValue(editingTx.occurred_at)
      const dateChanged = Boolean(txDate && txDate !== oldDateStr)
      const amountChanged = oldAmount !== value

      if (keepHistory && (amountChanged || dateChanged)) {
        const stamp = new Intl.DateTimeFormat('en-KE', { dateStyle: 'medium', timeZone: 'Africa/Nairobi' }).format(new Date())
        const notes: string[] = []
        if (amountChanged) notes.push(`Amount from ${money(oldAmount)}`)
        if (dateChanged) notes.push(`Date from ${dateTime(editingTx.occurred_at)}`)
        nextDesc = `${nextDesc} [Adjusted ${notes.join(' & ')} on ${stamp}]`
      }

      const {data,error}=await supabase
        .from('debt_transactions')
        .update({ amount: value, description: nextDesc, occurred_at: isoDate })
        .eq('id', editingTx.id)
        .select()
        .single()
      if(error) setError(error.message)
      else {
        setTxs(txs.map(t => t.id === editingTx.id ? (data as Tx) : t).sort((a,b)=>a.occurred_at.localeCompare(b.occurred_at)))
        setModal(null);setEditingTx(null);setAmount('');setDescription('')
        notify('Record updated')
      }
      setBusy(false)
      return
    }

    const pendingLineTotal =
      modal === 'debt' && entryMode === 'parts' && Number(qty) > 0 && Number(unitPrice) > 0
        ? Number(qty) * Number(unitPrice)
        : 0
    const effectiveItems: OrderLine[] =
      orderItems.length > 0
        ? orderItems
        : pendingLineTotal > 0
          ? [{ id: 'draft', partName: partName.trim() || 'Spare part', qty: Number(qty), unitPrice: Number(unitPrice) }]
          : []

    const value =
      modal === 'debt' && entryMode === 'parts' && effectiveItems.length > 0
        ? effectiveItems.reduce((sum, item) => sum + item.qty * item.unitPrice, 0)
        : Number(amount)

    if(!Number.isFinite(value)||value<=0){setError('Enter an amount greater than zero (or add an item to the order).');return}
    setBusy(true);setError('')

    const desc =
      description.trim() ||
      (modal === 'payment'
        ? 'Payment received'
        : effectiveItems.length > 0
          ? effectiveItems.map(item => `${item.partName} · ${item.qty} pcs @ ${money(item.unitPrice)}`).join('; ')
          : 'Additional items / purchase')

    const {data,error}=await supabase.from('debt_transactions').insert({
      owner_id:active.owner_id,
      party_id:active.id,
      kind:modal==='payment'?'payment':'debt',
      amount:value,
      occurred_at: isoDate,
      description: desc
    }).select().single()
    if(error)setError(error.message)
    else{
      if (modal === 'debt') {
        effectiveItems.forEach(item => rememberPartName(item.partName))
      }
      setTxs([...txs,data as Tx].sort((a,b)=>a.occurred_at.localeCompare(b.occurred_at)))
      setModal(null);setAmount('');setDescription('');setPartName('');setOrderItems([])
      notify(modal==='payment'?'Payment recorded':'Order added to running debt')
    }
    setBusy(false)
  }

  async function toggleCancelDebt(tx: Tx) {
    if (!supabase || viewer || tx.kind !== 'debt') return
    const nextCancelled = !isTxCancelled(tx)
    const nextStatus = nextCancelled ? 'cancelled' : 'active'
    const nextCancelledAt = nextCancelled ? new Date().toISOString() : null
    const nextDesc = nextCancelled
      ? (tx.description.includes('[CANCELLED]') ? tx.description : `${tx.description} [CANCELLED - returned / wrong fit]`)
      : tx.description.replace(/\s*\[CANCELLED[^\]]*\]/gi, '').trim()

    setBusy(true); setError('')
    let res = await supabase
      .from('debt_transactions')
      .update({ status: nextStatus, cancelled_at: nextCancelledAt, description: nextDesc })
      .eq('id', tx.id)
      .select()
      .single()

    if (res.error && /column|schema cache/i.test(res.error.message)) {
      res = await supabase
        .from('debt_transactions')
        .update({ description: nextDesc })
        .eq('id', tx.id)
        .select()
        .single()
    }

    if (res.error) setError(res.error.message)
    else {
      const updated = (res.data || { ...tx, status: nextStatus, cancelled_at: nextCancelledAt, description: nextDesc }) as Tx
      setTxs(txs.map(t => t.id === tx.id ? updated : t))
      if (editingTx?.id === tx.id) setEditingTx(updated)
      notify(nextCancelled ? 'Debt marked as cancelled' : 'Debt restored to active balance')
    }
    setBusy(false)
  }

  async function deleteTransaction(tx: Tx) {
    if (!supabase || viewer) return
    const ok = window.confirm(`Delete this ${tx.kind} of ${money(Number(tx.amount))}? This cannot be undone.`)
    if (!ok) return
    setBusy(true); setError('')
    const { error } = await supabase.from('debt_transactions').delete().eq('id', tx.id)
    if (error) setError(error.message)
    else {
      setTxs(txs.filter(t => t.id !== tx.id))
      if (editingTx?.id === tx.id) { setModal(null); setEditingTx(null) }
      notify('Entry deleted')
    }
    setBusy(false)
  }

  function receipt(p:Party, transactions:Tx[], balance:number){
    const doc=new jsPDF();doc.setFont('helvetica','bold');doc.setFontSize(20);doc.text(`${shopName.toUpperCase()} — STATEMENT`,16,20)
    doc.setFont('helvetica','normal');doc.setFontSize(10);doc.text('ACCOUNT STATEMENT',16,28)
    doc.text(`Name: ${p.name}`,16,42);doc.text(`Phone: ${p.phone||'Not provided'}`,16,49);doc.text(`Account type: ${p.direction==='owed_to_me'?'Customer':'Supplier'}`,16,56)
    doc.text(`Generated: ${dateTime(new Date().toISOString())}`,16,63)
    let y=76;doc.setFont('helvetica','bold');doc.text('Date / time',16,y);doc.text('Details',65,y);doc.text('Type',137,y);doc.text('Amount',166,y,{align:'right'});y+=7;doc.setFont('helvetica','normal')
    transactions.forEach(t=>{
      if(y>270){doc.addPage();y=20}
      const cancelled = isTxCancelled(t)
      const label = cancelled ? `${t.description} (CANCELLED)` : t.description
      const lines=doc.splitTextToSize(label,66)
      doc.text(dateTime(t.occurred_at),16,y);doc.text(lines,65,y)
      doc.text(cancelled?'Cancelled':t.kind==='debt'?'Added':'Payment',137,y)
      doc.text(`${t.kind==='debt'?'+':'-'}${Number(t.amount).toLocaleString('en-KE')}`,190,y,{align:'right'})
      y+=Math.max(7,lines.length*5)
    })
    y+=10;doc.setFont('helvetica','bold')
    const hasActive = transactions.some(t => !isTxCancelled(t))
    const isCleared = balance <= 0 && hasActive
    const figureLine = isCleared ? `Cleared amount: ${money(settledTotals[p.id]||0)}` : `Current balance: ${money(Math.max(0,balance))}`
    doc.text(figureLine,16,y);y+=8;doc.text(`Status: ${isCleared?'CLEARED':'OUTSTANDING'}`,16,y)
    doc.save(`Debtbook-${p.name.replace(/[^a-z0-9]/gi,'-')}-statement.pdf`)
  }

  function fullStatementPdf() {
    const doc = new jsPDF()
    doc.setFont('helvetica', 'bold'); doc.setFontSize(20)
    doc.text(`${shopName.toUpperCase()} — FULL LEDGER STATEMENT`, 16, 20)
    doc.setFont('helvetica', 'normal'); doc.setFontSize(10)
    doc.text(`Generated: ${dateTime(new Date().toISOString())}`, 16, 28)
    doc.text(`Owed to you: ${money(totals.in)}   |   You owe: ${money(totals.out)}   |   Net: ${money(totals.in - totals.out)}`, 16, 35)

    let y = 48
    parties.forEach(p => {
      if (y > 250) { doc.addPage(); y = 20 }
      const b = Number(balances[p.id] || 0)
      const pTxs = txs.filter(t => t.party_id === p.id)
      const isCleared = b <= 0 && pTxs.some(t => !isTxCancelled(t))
      doc.setFont('helvetica', 'bold'); doc.setFontSize(12)
      doc.text(`${p.name} (${p.direction === 'owed_to_me' ? 'Customer' : 'Supplier'}${p.phone ? ` · ${p.phone}` : ''})`, 16, y)
      y += 5
      doc.setFont('helvetica', 'normal'); doc.setFontSize(9)
      const balText = isCleared ? `CLEARED — Amount paid: ${money(settledTotals[p.id] || 0)}` : `OUTSTANDING — Balance: ${money(Math.max(0, b))}`
      doc.text(balText, 16, y)
      y += 6

      if (pTxs.length === 0) {
        doc.text('No transactions.', 20, y)
        y += 8
      } else {
        pTxs.forEach(t => {
          if (y > 272) { doc.addPage(); y = 20 }
          const tag = isTxCancelled(t) ? ' [CANCELLED]' : ''
          const descLines = doc.splitTextToSize(`${t.kind === 'debt' ? '+' : '-'}${money(Number(t.amount))} — ${t.description}${tag} (${dateTime(t.occurred_at)})`, 172)
          doc.text(descLines, 20, y)
          y += descLines.length * 4.5 + 2
        })
        y += 4
      }
    })

    doc.save(`Debtbook-${shopName.replace(/[^a-z0-9]/gi,'-')}-full-statement.pdf`)
    notify('Full statement PDF downloaded')
  }
    const ThemeToggle = () => (
    <button
      type="button"
      className="iconbtn"
      onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}
      title={theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'}
      aria-label="Toggle color theme"
    >
      {theme === 'light' ? <Moon size={18}/> : <Sun size={18}/>}
    </button>
  )

  if(!supabase)return <main className="setup"><div className="brandmark"><DollarSign size={18}/></div><h1>Debtbook</h1><p className="muted">Your private running-debt ledger.</p><div className="panel"><h3>Connect your secure database</h3><p>Add your Supabase project URL and anon key to the <code>.env</code> file. Follow <b>SETUP.md</b> in this project, then restart the app.</p></div></main>
  if(!sessionReady)return <main className="center muted">Loading Debtbook…</main>
  if(!user)return (
    <main className="auth">
      <div className="authbox">
        <div className="authhead">
          <div className="brandmark"><DollarSign size={18}/></div>
          <ThemeToggle />
        </div>
        <h1>Debtbook</h1>
        <p className="muted">A private ledger for money owed and money owing.</p>
        <form onSubmit={signIn}>
          <label>Email<input type="email" required value={email} onChange={e=>setEmail(e.target.value)}/></label>
          <label>Password<input type="password" minLength={6} required value={password} onChange={e=>setPassword(e.target.value)}/></label>
          {error&&<p className="error">{error}</p>}
          <button className="primary" disabled={busy}>{busy?'Please wait…':authMode==='signin'?'Sign in':'Create account'}</button>
        </form>
        <button className="linkbtn" onClick={()=>{setAuthMode(authMode==='signin'?'signup':'signin');setError('')}}>{authMode==='signin'?'Create your account':'Already have an account? Sign in'}</button>
      </div>
    </main>
  )

  const hasEditChange = Boolean(
    modal === 'edit_tx' &&
    editingTx &&
    (Number(amount) !== Number(editingTx.amount) || (txDate && txDate !== toLocalInputValue(editingTx.occurred_at)))
  )

  return (
    <div className="app">
      <div className="topbar">
        <div className="brand">
          <span className="brandmark"><DollarSign size={18}/></span>
          <b>Debtbook</b>
        </div>
        <div className="topbar-actions">
          <ThemeToggle />
          <button
            type="button"
            className="avatarbtn"
            onClick={() => { setShopDraft(shopName); setTab(tab === 'profile' ? 'all' : 'profile') }}
            title="Profile & Settings"
            aria-label="Open Profile and Settings"
          >
            <div className="avatar">{shopName[0]?.toUpperCase() || 'W'}</div>
          </button>
        </div>
      </div>

      <main className="main">
        {tab === 'profile' ? (
          <>
            <header>
              <div>
                <div className="eyebrow">ACCOUNT & SHOP</div>
                <h1>Profile & Settings</h1>
              </div>
              <button className="secondary addtop" onClick={() => setTab('all')}>
                <ArrowLeft size={15}/> Back
              </button>
            </header>

            <div className="profile-hero">
              <div className="profile-avatar-lg">{shopName[0]?.toUpperCase() || 'W'}</div>
              <div className="profile-meta">
                <b>{shopName}</b>
                <span>{parties.length} accounts · {txs.length} transactions</span>
                <div className="badge">{viewer ? 'Read-only Viewer' : 'Shop Ledger'}</div>
              </div>
            </div>

            <h3>Business / Shop Name</h3>
            <div className="settings-card" style={{ marginTop: 10 }}>
              <div className="settings-row" style={{ display: 'block' }}>
                <label>
                  Shop or Business Name (shown on profile & PDFs)
                  <div className="shop-edit-row">
                    <input
                      value={shopDraft}
                      onChange={e => setShopDraft(e.target.value)}
                      placeholder="e.g. Wangari Auto Electric Spares"
                    />
                    <button type="button" className="primary" onClick={saveShopName}>Save</button>
                  </div>
                </label>
              </div>
            </div>

            <h3>Statements & Data</h3>
            <div className="settings-card" style={{ marginTop: 10 }}>
              <div className="settings-row">
                <div>
                  <b>Full ledger statement</b>
                  <small>Download PDF with every account & transaction</small>
                </div>
                <button className="secondary" onClick={fullStatementPdf}>
                  <FileDown size={14}/> Full PDF
                </button>
              </div>
              <div className="settings-row">
                <div>
                  <b>Sync data</b>
                  <small>Reload latest records from Supabase</small>
                </div>
                <button className="secondary" onClick={() => { load(); notify('Data refreshed') }}>
                  <RefreshCw size={14}/> Sync
                </button>
              </div>
            </div>

            <h3>Preferences</h3>
            <div className="settings-card" style={{ marginTop: 10 }}>
              <div className="settings-row">
                <div>
                  <b>Appearance</b>
                  <small>Currently using {theme === 'light' ? 'Light mode' : 'Dark mode'}</small>
                </div>
                <button className="secondary" onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}>
                  {theme === 'light' ? <><Moon size={14}/> Dark</> : <><Sun size={14}/> Light</>}
                </button>
              </div>
              <div className="settings-row">
                <div>
                  <b>Show cleared accounts</b>
                  <small>Display cleared accounts in your list</small>
                </div>
                <button className="secondary" onClick={() => setShowCleared(!showCleared)}>
                  {showCleared ? 'On' : 'Off'}
                </button>
              </div>
            </div>

            <button className="btn-danger" onClick={signOut}>
              <LogOut size={16}/> Sign out
            </button>
          </>
        ) : (
          <>
            <header>
              <div>
                <div className="eyebrow">
                  {shopName.toUpperCase()} · {tab==='all'?'DASHBOARD':tab==='owed_to_me'?'CUSTOMER':'SUPPLIER'}
                </div>
                <h1>{tab==='all'?'Overview':tab==='owed_to_me'?'Customer':'Supplier'}</h1>
              </div>
              {!viewer && (
                <button className="primary addtop" onClick={openNewParty}>
                  <Plus size={16}/> New
                </button>
              )}
            </header>

            {error&&<div className="notice error">{error}<button onClick={()=>setError('')}><X size={14}/></button></div>}
            {viewer&&<div className="notice">Read-only viewing access · You can view accounts and download statements, but cannot change records.</div>}

            <section className="stats">
              {tab === 'all' && (
                <>
                  <div className="stat">
                    <span>Customer</span>
                    <strong className="green">{money(totals.in)}</strong>
                    <small>Outstanding receivables</small>
                  </div>
                  <div className="stat">
                    <span>Supplier</span>
                    <strong className="red">{money(totals.out)}</strong>
                    <small>Outstanding payables</small>
                  </div>
                  <div className="stat">
                    <span>Net position</span>
                    <strong>{money(totals.in - totals.out)}</strong>
                    <small>Receivables minus payables</small>
                  </div>
                </>
              )}
              {tab === 'owed_to_me' && (
                <div className="stat">
                  <span>Customer total</span>
                  <strong className="green">{money(totals.in)}</strong>
                  <small>{tabCount} customer {tabCount === 1 ? 'account' : 'accounts'}</small>
                </div>
              )}
              {tab === 'i_owe' && (
                <div className="stat">
                  <span>Supplier total</span>
                  <strong className="red">{money(totals.out)}</strong>
                  <small>{tabCount} supplier {tabCount === 1 ? 'account' : 'accounts'}</small>
                </div>
              )}
            </section>

            {tab === 'all' && parties.length > 0 && (
              <div className="full-stmt-bar">
                <button type="button" className="secondary" onClick={fullStatementPdf}>
                  <FileDown size={14}/> Full statement (all transactions)
                </button>
              </div>
            )}

            <section className="toolbar">
              <div className="search">
                <Search size={16}/>
                <input placeholder="Search people or phone" value={search} onChange={e=>setSearch(e.target.value)}/>
              </div>
              <button className="secondary" onClick={()=>load()} title="Refresh" aria-label="Refresh">
                <RefreshCw size={15}/>
              </button>
            </section>

            <div className="accounts-head">
              <button
                type="button"
                className="accounts-toggle"
                onClick={() => setAccountsOpen(o => !o)}
                aria-expanded={accountsOpen}
              >
                {accountsOpen ? <ChevronDown size={16}/> : <ChevronRight size={16}/>}
                <span>
                  {tab === 'owed_to_me' ? 'Customer accounts' : tab === 'i_owe' ? 'Supplier accounts' : 'Customer & supplier accounts'}
                </span>
              </button>
              <span className="accounts-meta">
                {filtered.length} {filtered.length === 1 ? 'account' : 'accounts'} · {accountsOpen ? 'Collapse' : 'Expand'}
              </span>
            </div>

            {accountsOpen && (
              <section className="list">
                {filtered.length===0?(
                  <div className="empty">
                    <Users size={28}/>
                    <h3>No accounts yet</h3>
                    <p>{tab==='all'?'Add a customer or supplier to start tracking running balances.':tab==='owed_to_me'?'No customer accounts found.':'No supplier accounts found.'}</p>
                    {!viewer&&<button className="primary" onClick={openNewParty}><Plus size={16}/> Add account</button>}
                  </div>
                ):filtered.map(p=>{
                  const pTxs = txs.filter(t=>t.party_id===p.id)
                  const b=Number(balances[p.id]||0)
                  const isCleared = b <= 0 && pTxs.some(t=>!isTxCancelled(t))
                  const settledAmt = Number(settledTotals[p.id]||0)
                  return (
                    <button
                      type="button"
                      className={`partyrow${pressingPartyId === p.id ? ' pressing' : ''}`}
                      key={p.id}
                      onPointerDown={() => startPartyPress(p)}
                      onPointerUp={cancelPartyPress}
                      onPointerLeave={cancelPartyPress}
                      onPointerCancel={cancelPartyPress}
                      onContextMenu={e => { e.preventDefault(); if (!viewer) void deleteParty(p) }}
                      onClick={() => {
                        if (suppressClickId === p.id) { setSuppressClickId(null); return }
                        setSelected(p.id)
                      }}
                    >
                      <div className="personicon">{p.name.slice(0,1).toUpperCase()}</div>
                      <div className="personmeta">
                        <b>{p.name}</b>
                        <span>{p.direction==='owed_to_me'?'Customer':'Supplier'}{p.phone?` · ${p.phone}`:''}</span>
                        <small>{pTxs.length} transactions</small>
                      </div>
                      <div className="rowbalance">
                        {isCleared ? (
                          <>
                            <b className="green">{money(settledAmt)}</b>
                            <span className="cleared">CLEARED</span>
                          </>
                        ) : (
                          <>
                            <b>{money(Math.max(0,b))}</b>
                            <span className="pending">OUTSTANDING</span>
                          </>
                        )}
                      </div>
                    </button>
                  )
                })}
              </section>
            )}
          </>
        )}

        <footer>
          <span>{shopName} · Debtbook</span>
          <span>All timestamps shown in EAT (UTC+3)</span>
        </footer>
      </main>

      <nav className="bottomnav">
        <button className={tab==='all'?'nav active':'nav'} onClick={()=>setTab('all')}>
          <Wallet size={19}/>
          <span>Overview</span>
        </button>
        <button className={tab==='owed_to_me'?'nav active':'nav'} onClick={()=>setTab('owed_to_me')}>
          <ArrowDownLeft size={19}/>
          <span>Customer</span>
        </button>
        <button className={tab==='i_owe'?'nav active':'nav'} onClick={()=>setTab('i_owe')}>
          <ArrowUpRight size={19}/>
          <span>Supplier</span>
        </button>
      </nav>
            {active&&(
        <div className="drawerback" onClick={()=>setSelected(null)}>
          <section className="drawer" onClick={e=>e.stopPropagation()}>
            <div className="drawertop">
              <div>
                <div className="eyebrow">{active.direction==='owed_to_me'?'CUSTOMER':'SUPPLIER'}</div>
                <h2>{active.name}</h2>
                <span className="muted">{active.phone||'No phone number'}{active.notes ? ` · ${active.notes}` : ''}</span>
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                {!viewer && (
                  <button className="iconbtn" onClick={()=>openEditParty(active)} title="Edit account details" aria-label="Edit account details">
                    <Pencil size={16}/>
                  </button>
                )}
                <button className="iconbtn" onClick={()=>setSelected(null)}><X/></button>
              </div>
            </div>
            <div className="balancecard">
              {activeBalance<=0 && activeNonCancelledTx.length > 0 ? (
                <>
                  <span>Cleared amount (paid to settle)</span>
                  <strong className="green">{money(activeSettled)}</strong>
                  <span className="cleared">CLEARED</span>
                </>
              ) : (
                <>
                  <span>Current outstanding balance</span>
                  <strong>{money(Math.max(0,activeBalance))}</strong>
                  <span className="pending">OUTSTANDING</span>
                </>
              )}
            </div>
            <div className="actions">
              {!viewer&&(
                <>
                  <button className="primary" onClick={()=>openNewTx('debt')}><Plus size={16}/> Add debt / items</button>
                  <button className="secondary" onClick={()=>openNewTx('payment')}><ArrowDownLeft size={16}/> Record payment</button>
                </>
              )}
              <button className="secondary" onClick={()=>receipt(active,activeTx,activeBalance)}><FileDown size={16}/> Account PDF</button>
              <button className="secondary" onClick={fullStatementPdf}><FileDown size={16}/> Full statement PDF</button>
            </div>

            <button
              type="button"
              className="history-head"
              onClick={() => setHistoryOpen(o => !o)}
              aria-expanded={historyOpen}
            >
              <span className="history-head-left">
                {historyOpen ? <ChevronDown size={16}/> : <ChevronRight size={16}/>}
                <h3>Account history</h3>
              </span>
              <span className="history-count">
                {activeTx.length} {activeTx.length === 1 ? 'entry' : 'entries'} · {historyOpen ? 'Hide' : 'Show'}
              </span>
            </button>

            {historyOpen && (
              <div className="history">
                {activeTx.length===0?<p className="muted">No transactions recorded yet.</p>:activeTx.map(t=>{
                  const cancelled = isTxCancelled(t)
                  return (
                    <div className={`txrow${cancelled ? ' cancelled' : ''}`} key={t.id}>
                      <div className="txicon">{t.kind==='debt'?<ArrowUpRight size={16}/>:<ArrowDownLeft size={16}/>}</div>
                      <div className="txdesc">
                        <b>{t.description}</b>
                        {cancelled && <span className="cancel-badge">CANCELLED</span>}
                        <span><Clock3 size={12}/> {dateTime(t.occurred_at)}</span>
                      </div>
                      <div className="txright">
                        <strong className={t.kind==='debt'?'red':'green'}>{t.kind==='debt'?'+':'−'}{money(Number(t.amount))}</strong>
                        {!viewer && (
                          <div className="txactions">
                            {t.kind === 'debt' && (
                              <button
                                type="button"
                                className="iconbtn"
                                disabled={busy}
                                onClick={() => toggleCancelDebt(t)}
                                title={cancelled ? 'Restore debt' : 'Cancel debt'}
                                aria-label={cancelled ? 'Restore debt' : 'Cancel debt'}
                              >
                                {cancelled ? <RotateCcw size={13}/> : <Ban size={13}/>}
                              </button>
                            )}
                            <button type="button" className="iconbtn" onClick={() => openEditTx(t)} title="Edit record" aria-label="Edit record">
                              <Pencil size={13}/>
                            </button>
                            <button type="button" className="iconbtn danger-icon" onClick={() => deleteTransaction(t)} title="Delete record" aria-label="Delete record">
                              <Trash2 size={13}/>
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
            <div className="drawerfoot">
              <span>Account created {dateTime(active.created_at)}</span>
              <button className="secondary" onClick={()=>receipt(active,activeTx,activeBalance)}>Download statement</button>
            </div>
          </section>
        </div>
      )}

      {modal&&(
        <div className="modalback" onClick={()=>{setModal(null);setEditingTx(null);setError('');setPartSuggestOpen(false);setProfileSuggestOpen(false)}}>
          <form className="modal" onSubmit={modal==='party'?createParty:modal==='edit_party'?savePartyEdit:saveTransaction} onClick={e=>e.stopPropagation()}>
            <div className="modalhead">
              <h2>
                {modal==='party'?'Create account':
                 modal==='edit_party'?'Edit account details':
                 modal==='edit_tx'?'Edit amount & record':
                 modal==='debt'?'Add debt / spare parts':
                 modal==='payment'?'Record a payment':'Share read-only access'}
              </h2>
              <button type="button" className="iconbtn" onClick={()=>{setModal(null);setEditingTx(null)}}><X/></button>
            </div>

            <div className="modal-body">
              {(modal==='party' || modal==='edit_party')?(
                <>
                  <div className="combo-wrap">
                    <label>Person or supplier name</label>
                    <div className="combo-row">
                      <input
                        required
                        value={partyName}
                        onFocus={()=>{if(modal==='party' && savedProfiles.length>0) setProfileSuggestOpen(true)}}
                        onChange={e=>{setPartyName(e.target.value); if(modal==='party') setProfileSuggestOpen(true)}}
                        placeholder="Type to search or enter a new name"
                      />
                      {modal==='party' && savedProfiles.length>0 && (
                        <button
                          type="button"
                          className="iconbtn"
                          onClick={()=>setProfileSuggestOpen(o=>!o)}
                          title="Toggle saved names"
                          aria-label="Toggle saved names"
                        >
                          <History size={16}/>
                        </button>
                      )}
                    </div>
                    {modal==='party' && profileSuggestOpen && profileSuggestions.length>0 && (
                      <div className="combo-menu">
                        {profileSuggestions.map(sp => (
                          <button
                            type="button"
                            key={sp.id}
                            className="combo-item"
                            onClick={()=>applySavedProfile(sp)}
                          >
                            <span>{sp.name}</span>
                            <small>{sp.phone || (sp.direction==='owed_to_me'?'Customer':'Supplier')}</small>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                  <label>Phone number (optional)<input value={phone} onChange={e=>setPhone(e.target.value)} placeholder="07…"/></label>
                  <label>Account type
                    <select value={direction} onChange={e=>setDirection(e.target.value as any)}>
                      <option value="owed_to_me">Customer</option>
                      <option value="i_owe">Supplier</option>
                    </select>
                  </label>
                  <label>Notes / vehicle / shop details (optional)<input value={partyNotes} onChange={e=>setPartyNotes(e.target.value)} placeholder="e.g. Kirinyaga Rd, Probox specialist"/></label>
                </>
              ):(
                <>
                  {modal === 'debt' && (
                    <div className="mode-switch">
                      <button
                        type="button"
                        className={`mode-btn${entryMode === 'parts' ? ' active' : ''}`}
                        onClick={() => setEntryMode('parts')}
                      >
                        Unit calculator
                      </button>
                      <button
                        type="button"
                        className={`mode-btn${entryMode === 'manual' ? ' active' : ''}`}
                        onClick={() => setEntryMode('manual')}
                      >
                        Manual entry
                      </button>
                    </div>
                  )}

                  {modal === 'debt' && entryMode === 'parts' ? (
                    <>
                      <div className="combo-wrap">
                        <label>Part name</label>
                        <div className="combo-row">
                          <input
                            value={partName}
                            onFocus={()=>{if(savedParts.length>0) setPartSuggestOpen(true)}}
                            onChange={e=>{setPartName(e.target.value); setPartSuggestOpen(true)}}
                            placeholder="Type part name or pick suggestion"
                          />
                          {savedParts.length>0 && (
                            <button
                              type="button"
                              className="iconbtn"
                              onClick={()=>setPartSuggestOpen(o=>!o)}
                              title="Toggle saved parts"
                              aria-label="Toggle saved parts"
                            >
                              <History size={16}/>
                            </button>
                          )}
                        </div>
                        {partSuggestOpen && partSuggestions.length>0 && (
                          <div className="combo-menu">
                            {partSuggestions.map(name => (
                              <button
                                type="button"
                                key={name}
                                className="combo-item"
                                onClick={()=>{setPartName(name); setPartSuggestOpen(false)}}
                              >
                                <span>{name}</span>
                                <small>Saved</small>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                      <div className="calc-grid">
                        <label>Quantity (pcs)<input type="number" min="1" step="1" value={qty} onChange={e=>setQty(e.target.value)} placeholder="3"/></label>
                        <label>Unit price (KES)<input type="number" min="0.01" step="0.01" value={unitPrice} onChange={e=>setUnitPrice(e.target.value)} placeholder="600"/></label>
                      </div>
                      <button type="button" className="secondary full" onClick={addPartToOrder}>
                        <Plus size={14}/> Add item to order
                      </button>
                      {orderItems.length > 0 && (
                        <div className="settings-card order-cart-scroll">
                          {orderItems.map(item => (
                            <div className="settings-row" key={item.id}>
                              <div>
                                <b>{item.partName}</b>
                                <small>{item.qty} pcs × {money(item.unitPrice)} = {money(item.qty * item.unitPrice)}</small>
                              </div>
                              <button
                                type="button"
                                className="iconbtn danger-icon"
                                onClick={() => removeOrderItem(item.id)}
                                aria-label="Remove item"
                              >
                                <Trash2 size={14}/>
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                      <div className="calc-total">
                        <span className="muted">Order total</span>
                        <strong>{money(Number(amount) || 0)}</strong>
                      </div>
                    </>
                  ) : (
                    <label>Amount (KES)<input required type="number" min="0.01" step="0.01" value={amount} onChange={e=>setAmount(e.target.value)} placeholder="5000"/></label>
                  )}

                  <label>Date & time<input required type="datetime-local" value={txDate} onChange={e=>setTxDate(e.target.value)}/></label>
                  <label>{modal==='payment'?'Payment details':'Summary / notes'}<textarea value={description} onChange={e=>setDescription(e.target.value)} placeholder={modal==='payment'?'Cash payment, M-Pesa…':'Auto-filled from your order items or add extra notes…'}/></label>
                  {hasEditChange && editingTx && (
                    <label className="checkboxrow">
                      <input type="checkbox" checked={keepHistory} onChange={e => setKeepHistory(e.target.checked)} />
                      <span>Keep previous amount/date in history note</span>
                    </label>
                  )}
                </>
              )}
              {error&&<p className="error">{error}</p>}
            </div>

            <div className="modal-footer">
              {modal === 'edit_tx' && editingTx ? (
                <div className="modal-split">
                  {editingTx.kind === 'debt' ? (
                    <button type="button" className="secondary full" disabled={busy} onClick={() => toggleCancelDebt(editingTx)}>
                      {isTxCancelled(editingTx) ? <><RotateCcw size={15}/> Restore</> : <><Ban size={15}/> Cancel debt</>}
                    </button>
                  ) : (
                    <button type="button" className="btn-danger" disabled={busy} onClick={() => deleteTransaction(editingTx)}>
                      <Trash2 size={15}/> Delete
                    </button>
                  )}
                  <button className="primary full" disabled={busy}>{busy?'Saving…':'Save changes'}</button>
                </div>
              ) : (
                <button className="primary full" disabled={busy}>
                  {busy?'Saving…':modal==='party'?'Create account':modal==='edit_party'?'Save account':modal==='payment'?'Save payment':modal==='debt'?'Add to running debt':'Continue'}
                </button>
              )}
            </div>
          </form>
        </div>
      )}

      {toast&&<div className="toast">{toast}</div>}
    </div>
  )
}
