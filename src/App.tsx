import { useEffect, useMemo, useState } from 'react'
import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js'
import { jsPDF } from 'jspdf'
import {
  ArrowDownLeft, ArrowUpRight, Plus, Search, LogOut, FileDown, X,
  Clock3, Wallet, Users, RefreshCw, DollarSign, Sun, Moon, Pencil,
  Trash2, ArrowLeft, ChevronDown, ChevronRight, Ban, RotateCcw, History,
  ClipboardList, CheckCircle2, Receipt
} from 'lucide-react'

type Party = { id:string; owner_id:string; name:string; phone:string|null; direction:'owed_to_me'|'i_owe'; notes:string|null; created_at:string }
type Tx = {
  id:string; party_id:string; owner_id:string; kind:'debt'|'payment';
  amount:number; description:string; occurred_at:string; created_at:string;
  status?: 'active'|'cancelled'|null; cancelled_at?: string|null
}
type OrderLine = { id:string; partName:string; qty:number; unitPrice:number }
type OrderStatus = 'unpaid'|'partial'|'paid'|'rolled_over'
type PaymentMethod = 'cash'|'mpesa'|'bank'|'none'
type DailyOrder = {
  id:string; owner_id:string; party_id:string|null; customer_name:string; phone:string|null;
  items_json:OrderLine[]; summary:string; total_amount:number; amount_paid:number;
  status:OrderStatus; payment_method:PaymentMethod; receipt_no:string|null;
  order_date:string; occurred_at:string; rolled_to_debt_tx_id:string|null; created_at:string
}
type DeleteTarget =
  | { type:'party'; party:Party }
  | { type:'tx'; tx:Tx }
  | { type:'order'; order:DailyOrder }

const DEFAULT_SHOP_NAME = 'Wangari Auto spares'
const SHOP_ADDRESS = 'RaceCourse Road, Racekan Building'
const SHOP_PHONES = '0720784457 / 0721729493'
const ORDERS_STORAGE_KEY = 'debtbook-daily-orders-v1'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined
const supabase: SupabaseClient | null = url && key ? createClient(url,key) : null
const money = (n:number) => new Intl.NumberFormat('en-KE',{style:'currency',currency:'KES',maximumFractionDigits:2}).format(n)
const dateTime = (s:string) => new Intl.DateTimeFormat('en-KE',{dateStyle:'medium',timeStyle:'short',timeZone:'Africa/Nairobi'}).format(new Date(s))
const eatDateKey = (s:string) => new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Nairobi'}).format(new Date(s))
const eatDayLabel = (dateKey:string) => new Intl.DateTimeFormat('en-KE',{weekday:'short',month:'short',day:'numeric',timeZone:'Africa/Nairobi'}).format(new Date(`${dateKey}T12:00:00+03:00`))

function toLocalInputValue(iso?: string): string {
  const d = iso ? new Date(iso) : new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function isTxCancelled(tx: Tx): boolean {
  return tx.status === 'cancelled' || /\[CANCELLED\]/i.test(tx.description)
}

function makeReceiptNo(): string {
  const d = new Date()
  const y = String(d.getFullYear()).slice(-2)
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  const rnd = Math.floor(1000 + Math.random() * 9000)
  return `WAE-${y}${m}${day}-${rnd}`
}

export default function App(){
  const [theme, setTheme] = useState<'light'|'dark'>(() => localStorage.getItem('debtbook-theme') === 'dark' ? 'dark' : 'light')
  const [showCleared, setShowCleared] = useState<boolean>(() => localStorage.getItem('debtbook-show-cleared') !== 'false')
  const [shopName, setShopName] = useState<string>(() => localStorage.getItem('debtbook-shop-name') || DEFAULT_SHOP_NAME)
  const [shopDraft, setShopDraft] = useState<string>(() => localStorage.getItem('debtbook-shop-name') || DEFAULT_SHOP_NAME)
  const [savedParts, setSavedParts] = useState<string[]>(() => {
    try {
      const parsed = JSON.parse(localStorage.getItem('debtbook-parts') || '[]')
      return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : []
    } catch { return [] }
  })

  const [user,setUser]=useState<User|null>(null), [sessionReady,setSessionReady]=useState(false)
  const [parties,setParties]=useState<Party[]>([]), [txs,setTxs]=useState<Tx[]>([])
  const [orders,setOrders]=useState<DailyOrder[]>(() => {
    try {
      const raw = JSON.parse(localStorage.getItem(ORDERS_STORAGE_KEY) || '[]')
      return Array.isArray(raw) ? raw : []
    } catch { return [] }
  })
  const [ordersDbAvailable, setOrdersDbAvailable] = useState(true)
  const [viewer,setViewer]=useState(false)
  const [tab,setTab]=useState<'all'|'orders'|'owed_to_me'|'i_owe'|'profile'>('all')
  const [search,setSearch]=useState(''), [selected,setSelected]=useState<string|null>(null)
  const [accountsOpen, setAccountsOpen] = useState(true)
  const [historyOpen, setHistoryOpen] = useState(true)
  const [modal,setModal]=useState<'party'|'edit_party'|'order'|'debt'|'payment'|'edit_tx'|'confirm_delete'|null>(null)
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null)
  const [entryMode, setEntryMode] = useState<'parts'|'manual'>('parts')
  const [partName, setPartName] = useState('')
  const [partSuggestOpen, setPartSuggestOpen] = useState(false)
  const [profileSuggestOpen, setProfileSuggestOpen] = useState(false)
  const [qty, setQty] = useState('1')
  const [unitPrice, setUnitPrice] = useState('')
  const [orderItems, setOrderItems] = useState<OrderLine[]>([])
  const [orderCustomer, setOrderCustomer] = useState('')
  const [orderPhone, setOrderPhone] = useState('')
  const [orderPartyId, setOrderPartyId] = useState<string>('')
  const [orderPayStatus, setOrderPayStatus] = useState<'unpaid'|'paid'|'partial'>('unpaid')
  const [orderPayMethod, setOrderPayMethod] = useState<PaymentMethod>('cash')
  const [orderPaidAmount, setOrderPaidAmount] = useState('')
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

  useEffect(() => { localStorage.setItem('debtbook-show-cleared', String(showCleared)) }, [showCleared])
  useEffect(() => { localStorage.setItem('debtbook-parts', JSON.stringify(savedParts.slice(0, 40))) }, [savedParts])
  useEffect(() => { localStorage.setItem(ORDERS_STORAGE_KEY, JSON.stringify(orders.slice(0, 250))) }, [orders])

  function rememberPartName(name: string) {
    const clean = name.trim()
    if (!clean) return
    setSavedParts(prev => [clean, ...prev.filter(p => p.toLowerCase() !== clean.toLowerCase())].slice(0, 40))
  }

  function addPartToOrder() {
    const name = partName.trim() || 'Spare part'
    const q = Number(qty), u = Number(unitPrice)
    if (!Number.isFinite(q) || q <= 0 || !Number.isFinite(u) || u <= 0) {
      setError('Enter a valid quantity and unit price to add an item.'); return
    }
    setError('')
    const nextItems: OrderLine[] = [
      ...orderItems,
      { id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, partName: name, qty: q, unitPrice: u }
    ]
    setOrderItems(nextItems)
    rememberPartName(name)
    setPartName(''); setPartSuggestOpen(false); setQty('1'); setUnitPrice('')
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
    if ((modal !== 'debt' && modal !== 'order') || entryMode !== 'parts') return
    if (orderItems.length > 0) {
      const total = orderItems.reduce((sum, item) => sum + item.qty * item.unitPrice, 0)
      setAmount(String(total))
      setDescription(orderItems.map(item => `${item.partName} · ${item.qty} pcs @ ${money(item.unitPrice)}`).join('; '))
      return
    }
    const q = Number(qty), u = Number(unitPrice)
    if (Number.isFinite(q) && q > 0 && Number.isFinite(u) && u > 0) {
      const total = q * u
      setAmount(String(total))
      setDescription(`${partName.trim() || 'Spare part'} · ${q} pcs @ ${money(u)}`)
    }
  }, [modal, entryMode, partName, qty, unitPrice, orderItems])

  function saveShopName() {
    const clean = shopDraft.trim() || DEFAULT_SHOP_NAME
    setShopName(clean); setShopDraft(clean)
    localStorage.setItem('debtbook-shop-name', clean)
    notify('Shop name updated')
  }
  const notify=(s:string)=>{setToast(s);window.setTimeout(()=>setToast(''),3000)}
    async function ensureCustomerParty(ownerId: string, name: string, phoneVal: string | null): Promise<Party | null> {
    if (!supabase) return null
    const cleanName = name.trim()
    const existing = parties.find(p => p.direction === 'owed_to_me' && p.name.trim().toLowerCase() === cleanName.toLowerCase())
    if (existing) return existing
    const { data, error: err } = await supabase.from('debt_parties').insert({
      owner_id: ownerId, name: cleanName, phone: phoneVal || null, direction: 'owed_to_me', notes: null
    }).select().single()
    if (err || !data) return null
    const created = data as Party
    setParties(prev => [created, ...prev])
    return created
  }

  async function rolloverPastUnpaidOrders(ownerId: string, currentOrders: DailyOrder[], currentTxs: Tx[]) {
    if (!supabase || viewer) return { orders: currentOrders, txs: currentTxs }
    const todayKey = eatDateKey(new Date().toISOString())
    let nextOrders = [...currentOrders]
    let nextTxs = [...currentTxs]
    let changed = false

    for (const ord of nextOrders) {
      if (ord.rolled_to_debt_tx_id) continue
      if (ord.status === 'paid' || ord.status === 'rolled_over') continue
      if (ord.order_date >= todayKey) continue

      const remaining = Math.max(0, Number(ord.total_amount) - Number(ord.amount_paid || 0))
      if (remaining <= 0) continue

      const party = await ensureCustomerParty(ownerId, ord.customer_name, ord.phone)
      if (!party) continue

      const { data: txData, error: txErr } = await supabase.from('debt_transactions').insert({
        owner_id: party.owner_id,
        party_id: party.id,
        kind: 'debt',
        amount: remaining,
        occurred_at: ord.occurred_at || new Date().toISOString(),
        description: `Order rollover (${eatDayLabel(ord.order_date)}): ${ord.summary || 'Unpaid order'}`
      }).select().single()
      if (txErr || !txData) continue

      const txRow = txData as Tx
      nextTxs = [...nextTxs, txRow]
      const updatedOrd: DailyOrder = { ...ord, party_id: party.id, status: 'rolled_over', rolled_to_debt_tx_id: txRow.id }
      nextOrders = nextOrders.map(o => o.id === ord.id ? updatedOrd : o)
      changed = true

      if (ordersDbAvailable) {
        await supabase.from('daily_orders').update({
          party_id: party.id, status: 'rolled_over', rolled_to_debt_tx_id: txRow.id
        }).eq('id', ord.id)
      }
    }

    if (changed) {
      nextTxs.sort((a,b) => a.occurred_at.localeCompare(b.occurred_at))
      setTxs(nextTxs)
      setOrders(nextOrders)
      notify('Unpaid past orders moved to Customer')
    }
    return { orders: nextOrders, txs: nextTxs }
  }

  async function load(u = user){
    if(!supabase||!u)return
    const {data:p,error:pe}=await supabase.from('debt_parties').select('*').order('created_at',{ascending:false})
    if(pe){setError(pe.message);return}
    const {data:t,error:te}=await supabase.from('debt_transactions').select('*').order('occurred_at',{ascending:true})
    if(te){setError(te.message);return}
    const loadedTxs = (t||[]) as Tx[]
    setParties((p||[]) as Party[])
    setTxs(loadedTxs)

    let loadedOrders = orders
    const {data:o,error:oe}=await supabase.from('daily_orders').select('*').order('occurred_at',{ascending:false})
    if (!oe && o) {
      setOrdersDbAvailable(true)
      loadedOrders = (o as any[]).map(row => ({
        ...row,
        items_json: Array.isArray(row.items_json) ? row.items_json : []
      }))
      setOrders(loadedOrders)
    } else {
      setOrdersDbAvailable(false)
    }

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
    const isViewer = !owns && (p||[]).length>0
    setViewer(isViewer)
    if (!isViewer) await rolloverPastUnpaidOrders(u.id, loadedOrders, loadedTxs)
  }

  useEffect(()=>{if(!supabase){setSessionReady(true);return}
    supabase.auth.getSession().then(({data})=>{setUser(data.session?.user??null);setSessionReady(true);if(data.session?.user)load(data.session.user)})
    const {data:{subscription}}=supabase.auth.onAuthStateChange((_e,s)=>{setUser(s?.user??null);if(s?.user)load(s.user);else{setParties([]);setTxs([])}})
    return ()=>subscription.unsubscribe()
  },[])

  const balances=useMemo(()=>Object.fromEntries(parties.map(p=>[
    p.id,
    txs.filter(t=>t.party_id===p.id && !isTxCancelled(t)).reduce((v,t)=>v+(t.kind==='debt'?Number(t.amount):-Number(t.amount)),0)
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
      const k = `${p.name.trim().toLowerCase()}|${(p.phone || '').trim()}`
      if (!map.has(k)) map.set(k, p)
    }
    return Array.from(map.values())
  }, [parties])

  const profileQuery = modal === 'order' ? orderCustomer : partyName
  const profileSuggestions = useMemo(() => {
    const q = profileQuery.trim().toLowerCase()
    if (!q) return savedProfiles.slice(0, 8)
    return savedProfiles.filter(sp => `${sp.name} ${sp.phone || ''}`.toLowerCase().includes(q)).slice(0, 8)
  }, [savedProfiles, profileQuery])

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
    return matchesTab && matchesSearch && (showCleared || b > 0 || !hasActiveTx)
  })

  const ordersByDay = useMemo(() => {
    const q = search.trim().toLowerCase()
    const list = orders.filter(o => !q || `${o.customer_name} ${o.phone || ''} ${o.summary}`.toLowerCase().includes(q))
    const map = new Map<string, DailyOrder[]>()
    for (const o of list) {
      const k = o.order_date || eatDateKey(o.occurred_at)
      const arr = map.get(k) || []
      arr.push(o)
      map.set(k, arr)
    }
    return Array.from(map.entries()).sort((a,b) => b[0].localeCompare(a[0]))
  }, [orders, search])

  const active=parties.find(p=>p.id===selected)||null
  const activeTx=active?txs.filter(t=>t.party_id===active.id):[]
  const activeNonCancelledTx = activeTx.filter(t => !isTxCancelled(t))
  const activeBalance=active?Number(balances[active.id]||0):0
  const activeSettled=active?Number(settledTotals[active.id]||0):0
  const tabCount = parties.filter(p => tab === 'all' || p.direction === tab).length

  function openNewParty() {
    setPartyName(''); setPhone(''); setPartyNotes('')
    setDirection(tab==='i_owe'?'i_owe':'owed_to_me')
    setProfileSuggestOpen(false); setError(''); setModal('party')
  }
  function openEditParty(p: Party) {
    setPartyName(p.name); setPhone(p.phone || ''); setPartyNotes(p.notes || ''); setDirection(p.direction)
    setProfileSuggestOpen(false); setError(''); setModal('edit_party')
  }
  function openNewOrder() {
    setEditingTx(null); setAmount(''); setDescription(''); setPartName(''); setPartSuggestOpen(false)
    setQty('1'); setUnitPrice(''); setOrderItems([]); setEntryMode('parts')
    setOrderCustomer(''); setOrderPhone(''); setOrderPartyId('')
    setOrderPayStatus('unpaid'); setOrderPayMethod('cash'); setOrderPaidAmount('')
    setTxDate(toLocalInputValue()); setError(''); setModal('order')
  }
  function openNewTx(kind: 'debt' | 'payment') {
    setEditingTx(null); setAmount(''); setDescription(''); setPartName(''); setPartSuggestOpen(false)
    setQty('1'); setUnitPrice(''); setOrderItems([]); setEntryMode(kind === 'debt' ? 'parts' : 'manual')
    setTxDate(toLocalInputValue()); setError(''); setModal(kind)
  }
  function openEditTx(tx: Tx) {
    setEditingTx(tx); setAmount(String(tx.amount)); setDescription(tx.description)
    setTxDate(toLocalInputValue(tx.occurred_at)); setKeepHistory(true); setError(''); setModal('edit_tx')
  }
  function applySavedProfile(profile: Party) {
    if (modal === 'order') {
      setOrderCustomer(profile.name); setOrderPhone(profile.phone || ''); setOrderPartyId(profile.id)
    } else {
      setPartyName(profile.name); setPhone(profile.phone || ''); setDirection(profile.direction)
      if (profile.notes) setPartyNotes(profile.notes)
    }
    setProfileSuggestOpen(false)
  }

  function requestDelete(target: DeleteTarget) {
    if (viewer) return
    setError('')
    setDeleteTarget(target)
    setModal('confirm_delete')
  }

  async function confirmDelete() {
    if (!supabase || viewer || !deleteTarget) return
    setBusy(true); setError('')

    if (deleteTarget.type === 'party') {
      const party = deleteTarget.party
      const { error: txErr } = await supabase.from('debt_transactions').delete().eq('party_id', party.id)
      if (txErr) { setError(txErr.message); setBusy(false); return }
      const { error: partyErr } = await supabase.from('debt_parties').delete().eq('id', party.id)
      if (partyErr) { setError(partyErr.message); setBusy(false); return }
      setParties(prev => prev.filter(p => p.id !== party.id))
      setTxs(prev => prev.filter(t => t.party_id !== party.id))
      if (selected === party.id) setSelected(null)
      notify(`Deleted ${party.name}`)
    } else if (deleteTarget.type === 'tx') {
      const tx = deleteTarget.tx
      const { error: txErr } = await supabase.from('debt_transactions').delete().eq('id', tx.id)
      if (txErr) { setError(txErr.message); setBusy(false); return }
      setTxs(prev => prev.filter(t => t.id !== tx.id))
      if (editingTx?.id === tx.id) setEditingTx(null)
      notify('Entry deleted')
    } else if (deleteTarget.type === 'order') {
      const ord = deleteTarget.order
      if (ordersDbAvailable) {
        const { error: oErr } = await supabase.from('daily_orders').delete().eq('id', ord.id)
        if (oErr && !/relation|schema cache/i.test(oErr.message)) {
          setError(oErr.message); setBusy(false); return
        }
      }
      setOrders(prev => prev.filter(o => o.id !== ord.id))
      notify('Order deleted')
    }

    setDeleteTarget(null)
    setModal(null)
    setBusy(false)
  }

  async function signIn(e:React.FormEvent){e.preventDefault();if(!supabase)return;setBusy(true);setError('');const fn=authMode==='signin'?supabase.auth.signInWithPassword({email,password}):supabase.auth.signUp({email,password});const {error}=await fn;if(error)setError(error.message);else notify(authMode==='signin'?'Signed in':'Account created.');setBusy(false)}
  async function signOut(){await supabase?.auth.signOut();setUser(null);setTab('all')}

  async function createParty(e:React.FormEvent){
    e.preventDefault();if(!supabase||!user)return;setBusy(true);setError('')
    const {data,error}=await supabase.from('debt_parties').insert({owner_id:user.id,name:partyName.trim(),phone:phone.trim()||null,direction,notes:partyNotes.trim()||null}).select().single()
    if(error)setError(error.message)
    else{setParties([data as Party,...parties]);setSelected(data.id);setModal(null);notify('Account created')}
    setBusy(false)
  }
  async function savePartyEdit(e:React.FormEvent){
    e.preventDefault();if(!supabase||!user||!active)return;setBusy(true);setError('')
    const {data,error}=await supabase.from('debt_parties').update({name:partyName.trim(),phone:phone.trim()||null,direction,notes:partyNotes.trim()||null}).eq('id',active.id).select().single()
    if(error)setError(error.message)
    else{setParties(parties.map(p=>p.id===active.id?(data as Party):p));setModal(null);notify('Account updated')}
    setBusy(false)
  }
    function orderReceiptPdf(ord: DailyOrder) {
    const lines = ord.items_json && ord.items_json.length > 0
      ? ord.items_json
      : [{ id: '1', partName: ord.summary || 'Spare parts order', qty: 1, unitPrice: Number(ord.total_amount) }]
    const estHeight = 122 + lines.length * 14
    const doc = new jsPDF({ unit: 'mm', format: [80, Math.max(138, estHeight)] })
    let y = 10
    const center = (txt: string, size = 9, bold = false) => {
      doc.setFont('helvetica', bold ? 'bold' : 'normal'); doc.setFontSize(size)
      doc.text(txt, 40, y, { align: 'center' }); y += size * 0.48 + 1.5
    }
    center(shopName.toUpperCase(), 10, true)
    center(SHOP_ADDRESS, 7.2, false)
    center(SHOP_PHONES, 7.2, false)
    center('ORDER RECEIPT', 9.5, true)
    doc.line(5, y, 75, y); y += 4

    doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5)
    doc.text(`Receipt: ${ord.receipt_no || ord.id.slice(0,8).toUpperCase()}`, 5, y); y += 4
    doc.text(`Date: ${dateTime(ord.occurred_at)}`, 5, y); y += 4
    doc.text(`Customer: ${ord.customer_name}`, 5, y); y += 4
    if (ord.phone) { doc.text(`Phone: ${ord.phone}`, 5, y); y += 4 }
    doc.text(`Status: ${ord.status.toUpperCase()} (${ord.payment_method.toUpperCase()})`, 5, y); y += 4
    doc.line(5, y, 75, y); y += 4

    doc.setFont('helvetica', 'bold'); doc.text('ITEM', 5, y); doc.text('TOTAL', 75, y, { align: 'right' }); y += 4
    doc.setFont('helvetica', 'normal')
    for (const item of lines) {
      const wrapped = doc.splitTextToSize(item.partName, 48)
      doc.text(wrapped, 5, y)
      const lineTotal = Number(item.qty) * Number(item.unitPrice)
      doc.text(Number(lineTotal).toLocaleString('en-KE'), 75, y, { align: 'right' })
      y += wrapped.length * 3.8
      doc.setFontSize(7); doc.text(`${item.qty} x ${Number(item.unitPrice).toLocaleString('en-KE')}`, 7, y); doc.setFontSize(7.5)
      y += 4.2
    }
    doc.line(5, y, 75, y); y += 4.5
    doc.setFont('helvetica', 'bold'); doc.setFontSize(9)
    doc.text('TOTAL', 5, y); doc.text(money(Number(ord.total_amount)), 75, y, { align: 'right' }); y += 4.5
    if (Number(ord.amount_paid) > 0) {
      doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5)
      doc.text('PAID', 5, y); doc.text(money(Number(ord.amount_paid)), 75, y, { align: 'right' }); y += 4
    }
    y += 3; center('Thank you for your business!', 7.5, false)
    doc.save(`Receipt-${ord.receipt_no || ord.customer_name.replace(/[^a-z0-9]/gi,'-')}.pdf`)
  }

  async function markOrderPaid(ord: DailyOrder) {
    if (!supabase || viewer) return
    setBusy(true); setError('')
    const receiptNo = ord.receipt_no || makeReceiptNo()
    const updated: DailyOrder = { ...ord, status: 'paid', amount_paid: Number(ord.total_amount), payment_method: ord.payment_method === 'none' ? 'cash' : ord.payment_method, receipt_no: receiptNo }
    if (ordersDbAvailable) {
      const { error: err } = await supabase.from('daily_orders').update({ status: 'paid', amount_paid: updated.amount_paid, payment_method: updated.payment_method, receipt_no: receiptNo }).eq('id', ord.id)
      if (err) setOrdersDbAvailable(false)
    }
    setOrders(prev => prev.map(o => o.id === ord.id ? updated : o))
    notify('Order marked as paid — receipt ready')
    setBusy(false)
  }

  async function moveOrderToDebt(ord: DailyOrder) {
    if (!supabase || viewer || ord.rolled_to_debt_tx_id) return
    const remaining = Math.max(0, Number(ord.total_amount) - Number(ord.amount_paid || 0))
    if (remaining <= 0) { notify('Order has no unpaid balance'); return }
    setBusy(true); setError('')
    const party = await ensureCustomerParty(ord.owner_id, ord.customer_name, ord.phone)
    if (!party) { setError('Could not find or create customer account'); setBusy(false); return }
    const { data: txData, error: txErr } = await supabase.from('debt_transactions').insert({
      owner_id: party.owner_id, party_id: party.id, kind: 'debt', amount: remaining,
      occurred_at: ord.occurred_at, description: `Order (${eatDayLabel(ord.order_date)}): ${ord.summary}`
    }).select().single()
    if (txErr || !txData) { setError(txErr?.message || 'Failed to move to debt'); setBusy(false); return }
    const txRow = txData as Tx
    setTxs(prev => [...prev, txRow].sort((a,b) => a.occurred_at.localeCompare(b.occurred_at)))
    const updated: DailyOrder = { ...ord, party_id: party.id, status: 'rolled_over', rolled_to_debt_tx_id: txRow.id }
    if (ordersDbAvailable) {
      await supabase.from('daily_orders').update({ party_id: party.id, status: 'rolled_over', rolled_to_debt_tx_id: txRow.id }).eq('id', ord.id)
    }
    setOrders(prev => prev.map(o => o.id === ord.id ? updated : o))
    notify(`Moved ${money(remaining)} to ${party.name}`)
    setBusy(false)
  }

  async function saveTransaction(e:React.FormEvent){
    e.preventDefault()
    if(!supabase||!user)return
    const isoDate = txDate ? new Date(txDate).toISOString() : new Date().toISOString()
    const pendingLineTotal = (modal === 'debt' || modal === 'order') && entryMode === 'parts' && Number(qty) > 0 && Number(unitPrice) > 0 ? Number(qty) * Number(unitPrice) : 0
    const effectiveItems: OrderLine[] = orderItems.length > 0 ? orderItems : pendingLineTotal > 0 ? [{ id: 'draft', partName: partName.trim() || 'Spare part', qty: Number(qty), unitPrice: Number(unitPrice) }] : []
    const value = (modal === 'debt' || modal === 'order') && entryMode === 'parts' && effectiveItems.length > 0 ? effectiveItems.reduce((s,i)=>s+i.qty*i.unitPrice,0) : Number(amount)
    const desc = description.trim() || (modal==='payment'?'Payment received':effectiveItems.length>0?effectiveItems.map(i=>`${i.partName} · ${i.qty} pcs @ ${money(i.unitPrice)}`).join('; '):'Spare parts order')

    if (modal === 'order') {
      const custName = orderCustomer.trim()
      if (!custName || !Number.isFinite(value) || value <= 0) { setError('Enter customer name and order total.'); return }
      setBusy(true); setError('')
      const party = await ensureCustomerParty(user.id, custName, orderPhone.trim() || null)
      const paidAmt = orderPayStatus === 'paid' ? value : orderPayStatus === 'partial' ? Math.min(value, Math.max(0, Number(orderPaidAmount) || 0)) : 0
      const remaining = Math.max(0, value - paidAmt)
      const receiptNo = paidAmt > 0 ? makeReceiptNo() : null
      const ordDate = eatDateKey(isoDate)
      const draftOrder: DailyOrder = {
        id: (globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2,8)}`),
        owner_id: user.id, party_id: party?.id || orderPartyId || null, customer_name: custName, phone: orderPhone.trim() || null,
        items_json: effectiveItems, summary: desc, total_amount: value, amount_paid: paidAmt,
        status: orderPayStatus === 'paid' ? 'paid' : orderPayStatus === 'partial' ? 'partial' : 'unpaid',
        payment_method: paidAmt > 0 ? orderPayMethod : 'none', receipt_no: receiptNo,
        order_date: ordDate, occurred_at: isoDate, rolled_to_debt_tx_id: null, created_at: new Date().toISOString()
      }
      let savedOrder = draftOrder
      if (ordersDbAvailable) {
        const { data: oData, error: oErr } = await supabase.from('daily_orders').insert({
          owner_id: draftOrder.owner_id, party_id: draftOrder.party_id, customer_name: draftOrder.customer_name, phone: draftOrder.phone,
          items_json: draftOrder.items_json, summary: draftOrder.summary, total_amount: draftOrder.total_amount, amount_paid: draftOrder.amount_paid,
          status: draftOrder.status, payment_method: draftOrder.payment_method, receipt_no: draftOrder.receipt_no,
          order_date: draftOrder.order_date, occurred_at: draftOrder.occurred_at
        }).select().single()
        if (!oErr && oData) savedOrder = { ...(oData as any), items_json: Array.isArray((oData as any).items_json) ? (oData as any).items_json : effectiveItems }
        else if (oErr) setOrdersDbAvailable(false)
      }
      if (remaining > 0 && party) {
        const { data: txData } = await supabase.from('debt_transactions').insert({
          owner_id: party.owner_id, party_id: party.id, kind: 'debt', amount: remaining, occurred_at: isoDate, description: `Order: ${desc}`
        }).select().single()
        if (txData) {
          const txRow = txData as Tx
          setTxs(prev => [...prev, txRow].sort((a,b) => a.occurred_at.localeCompare(b.occurred_at)))
          savedOrder = { ...savedOrder, rolled_to_debt_tx_id: txRow.id }
          if (ordersDbAvailable) await supabase.from('daily_orders').update({ rolled_to_debt_tx_id: txRow.id }).eq('id', savedOrder.id)
        }
      }
      effectiveItems.forEach(i => rememberPartName(i.partName))
      setOrders(prev => [savedOrder, ...prev])
      setModal(null); setOrderItems([]); setAmount(''); setDescription('')
      notify(paidAmt >= value ? 'Paid order saved — receipt ready' : 'Order recorded')
      setBusy(false); return
    }

    if (!active) return
    if (modal === 'edit_tx' && editingTx) {
      if(!Number.isFinite(value)||value<=0){setError('Enter an amount greater than zero.');return}
      setBusy(true);setError('')
      let nextDesc = description.trim() || editingTx.description
      const oldAmount = Number(editingTx.amount), oldDateStr = toLocalInputValue(editingTx.occurred_at)
      if (keepHistory && (oldAmount !== value || (txDate && txDate !== oldDateStr))) {
        const stamp = new Intl.DateTimeFormat('en-KE', { dateStyle: 'medium', timeZone: 'Africa/Nairobi' }).format(new Date())
        const notes: string[] = []
        if (oldAmount !== value) notes.push(`Amount from ${money(oldAmount)}`)
        if (txDate && txDate !== oldDateStr) notes.push(`Date from ${dateTime(editingTx.occurred_at)}`)
        nextDesc = `${nextDesc} [Adjusted ${notes.join(' & ')} on ${stamp}]`
      }
      const {data,error}=await supabase.from('debt_transactions').update({ amount: value, description: nextDesc, occurred_at: isoDate }).eq('id', editingTx.id).select().single()
      if(error) setError(error.message)
      else { setTxs(txs.map(t => t.id === editingTx.id ? (data as Tx) : t).sort((a,b)=>a.occurred_at.localeCompare(b.occurred_at))); setModal(null); setEditingTx(null); notify('Record updated') }
      setBusy(false); return
    }

    if(!Number.isFinite(value)||value<=0){setError('Enter an amount greater than zero.');return}
    setBusy(true);setError('')
    const {data,error}=await supabase.from('debt_transactions').insert({ owner_id:active.owner_id, party_id:active.id, kind:modal==='payment'?'payment':'debt', amount:value, occurred_at:isoDate, description:desc }).select().single()
    if(error)setError(error.message)
    else{
      if (modal === 'debt') effectiveItems.forEach(i => rememberPartName(i.partName))
      setTxs([...txs,data as Tx].sort((a,b)=>a.occurred_at.localeCompare(b.occurred_at)))
      setModal(null);setAmount('');setDescription('');setPartName('');setOrderItems([])
      notify(modal==='payment'?'Payment recorded':'Order added to running debt')
    }
    setBusy(false)
  }

  async function toggleCancelDebt(tx: Tx) {
    if (!supabase || viewer || tx.kind !== 'debt') return
    const nextCancelled = !isTxCancelled(tx)
    const nextDesc = nextCancelled ? (tx.description.includes('[CANCELLED]') ? tx.description : `${tx.description} [CANCELLED - returned / wrong fit]`) : tx.description.replace(/\s*\[CANCELLED[^\]]*\]/gi, '').trim()
    setBusy(true); setError('')
    let res = await supabase.from('debt_transactions').update({ status: nextCancelled ? 'cancelled' : 'active', cancelled_at: nextCancelled ? new Date().toISOString() : null, description: nextDesc }).eq('id', tx.id).select().single()
    if (res.error && /column|schema cache/i.test(res.error.message)) res = await supabase.from('debt_transactions').update({ description: nextDesc }).eq('id', tx.id).select().single()
    if (res.error) setError(res.error.message)
    else { const updated = (res.data || { ...tx, description: nextDesc }) as Tx; setTxs(txs.map(t => t.id === tx.id ? updated : t)); if (editingTx?.id === tx.id) setEditingTx(updated); notify(nextCancelled ? 'Debt marked as cancelled' : 'Debt restored') }
    setBusy(false)
  }

  function receipt(p:Party, transactions:Tx[], balance:number){
    const doc=new jsPDF();doc.setFont('helvetica','bold');doc.setFontSize(20);doc.text(`${shopName.toUpperCase()} — STATEMENT`,16,20)
    doc.setFont('helvetica','normal');doc.setFontSize(10);doc.text(`${SHOP_ADDRESS} · ${SHOP_PHONES}`,16,28)
    doc.text(`Name: ${p.name}`,16,42);doc.text(`Phone: ${p.phone||'Not provided'}`,16,49);doc.text(`Account type: ${p.direction==='owed_to_me'?'Customer':'Supplier'}`,16,56);doc.text(`Generated: ${dateTime(new Date().toISOString())}`,16,63)
    let y=76;doc.setFont('helvetica','bold');doc.text('Date / time',16,y);doc.text('Details',65,y);doc.text('Type',137,y);doc.text('Amount',166,y,{align:'right'});y+=7;doc.setFont('helvetica','normal')
    transactions.forEach(t=>{
      if(y>270){doc.addPage();y=20}
      const cancelled = isTxCancelled(t)
      const lines=doc.splitTextToSize(cancelled ? `${t.description} (CANCELLED)` : t.description,66)
      doc.text(dateTime(t.occurred_at),16,y);doc.text(lines,65,y);doc.text(cancelled?'Cancelled':t.kind==='debt'?'Added':'Payment',137,y);doc.text(`${t.kind==='debt'?'+':'-'}${Number(t.amount).toLocaleString('en-KE')}`,190,y,{align:'right'})
      y+=Math.max(7,lines.length*5)
    })
    y+=10;doc.setFont('helvetica','bold')
    const isCleared = balance <= 0 && transactions.some(t => !isTxCancelled(t))
    doc.text(isCleared ? `Cleared amount: ${money(settledTotals[p.id]||0)}` : `Current balance: ${money(Math.max(0,balance))}`,16,y);y+=8;doc.text(`Status: ${isCleared?'CLEARED':'OUTSTANDING'}`,16,y)
    doc.save(`Debtbook-${p.name.replace(/[^a-z0-9]/gi,'-')}-statement.pdf`)
  }

  function fullStatementPdf() {
    const doc = new jsPDF(); doc.setFont('helvetica','bold'); doc.setFontSize(20); doc.text(`${shopName.toUpperCase()} — FULL LEDGER STATEMENT`,16,20)
    doc.setFont('helvetica','normal'); doc.setFontSize(10); doc.text(`${SHOP_ADDRESS} · ${SHOP_PHONES}`,16,28)
    doc.text(`Generated: ${dateTime(new Date().toISOString())}`,16,35)
    doc.text(`Customer: ${money(totals.in)}   |   Supplier: ${money(totals.out)}   |   Net: ${money(totals.in - totals.out)}`,16,42)
    let y = 54
    parties.forEach(p => {
      if (y > 250) { doc.addPage(); y = 20 }
      const b = Number(balances[p.id]||0), pTxs = txs.filter(t=>t.party_id===p.id), isCleared = b <= 0 && pTxs.some(t=>!isTxCancelled(t))
      doc.setFont('helvetica','bold'); doc.setFontSize(12); doc.text(`${p.name} (${p.direction==='owed_to_me'?'Customer':'Supplier'}${p.phone?` · ${p.phone}`:''})`,16,y); y+=5
      doc.setFont('helvetica','normal'); doc.setFontSize(9); doc.text(isCleared?`CLEARED — Amount paid: ${money(settledTotals[p.id]||0)}`:`OUTSTANDING — Balance: ${money(Math.max(0,b))}`,16,y); y+=6
      if (pTxs.length===0){doc.text('No transactions.',20,y);y+=8} else {
        pTxs.forEach(t=>{if(y>272){doc.addPage();y=20};const lines=doc.splitTextToSize(`${t.kind==='debt'?'+':'-'}${money(Number(t.amount))} — ${t.description}${isTxCancelled(t)?' [CANCELLED]':''} (${dateTime(t.occurred_at)})`,172);doc.text(lines,20,y);y+=lines.length*4.5+2})
        y+=4
      }
    })
    doc.save(`Debtbook-${shopName.replace(/[^a-z0-9]/gi,'-')}-full-statement.pdf`); notify('Full statement PDF downloaded')
  }
    const ThemeToggle = () => (
    <button type="button" className="iconbtn" onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')} aria-label="Toggle color theme">
      {theme === 'light' ? <Moon size={18}/> : <Sun size={18}/>}
    </button>
  )
  if(!supabase)return <main className="setup"><div className="brandmark"><DollarSign size={18}/></div><h1>Debtbook</h1><p className="muted">Connect Supabase in <code>.env</code>.</p></main>
  if(!sessionReady)return <main className="center muted">Loading Debtbook…</main>
  if(!user)return (
    <main className="auth"><div className="authbox"><div className="authhead"><div className="brandmark"><DollarSign size={18}/></div><ThemeToggle /></div><h1>Debtbook</h1>
      <form onSubmit={signIn}><label>Email<input type="email" required value={email} onChange={e=>setEmail(e.target.value)}/></label><label>Password<input type="password" minLength={6} required value={password} onChange={e=>setPassword(e.target.value)}/></label>{error&&<p className="error">{error}</p>}<button className="primary" disabled={busy}>{busy?'Please wait…':authMode==='signin'?'Sign in':'Create account'}</button></form>
      <button className="linkbtn" onClick={()=>{setAuthMode(authMode==='signin'?'signup':'signin');setError('')}}>{authMode==='signin'?'Create your account':'Already have an account? Sign in'}</button>
    </div></main>
  )
  const hasEditChange = Boolean(modal === 'edit_tx' && editingTx && (Number(amount) !== Number(editingTx.amount) || (txDate && txDate !== toLocalInputValue(editingTx.occurred_at))))

  return (
    <div className="app">
      <div className="topbar">
        <div className="brand"><span className="brandmark"><DollarSign size={18}/></span><b>Debtbook</b></div>
        <div className="topbar-actions"><ThemeToggle /><button type="button" className="avatarbtn" onClick={() => { setShopDraft(shopName); setTab(tab === 'profile' ? 'all' : 'profile') }}><div className="avatar">{shopName[0]?.toUpperCase() || 'W'}</div></button></div>
      </div>

      <main className="main">
        {tab === 'profile' ? (
          <>
            <header><div><div className="eyebrow">ACCOUNT & SHOP</div><h1>Profile & Settings</h1></div><button className="secondary addtop" onClick={() => setTab('all')}><ArrowLeft size={15}/> Back</button></header>
            <div className="profile-hero"><div className="profile-avatar-lg">{shopName[0]?.toUpperCase() || 'W'}</div><div className="profile-meta"><b>{shopName}</b><span>{SHOP_ADDRESS} · {SHOP_PHONES}</span><div className="badge">{viewer ? 'Read-only Viewer' : 'Shop Ledger'}</div></div></div>
            <h3>Business / Shop Name</h3>
            <div className="settings-card" style={{ marginTop: 10 }}><div className="settings-row" style={{ display: 'block' }}><label>Shop Name<div className="shop-edit-row"><input value={shopDraft} onChange={e => setShopDraft(e.target.value)}/><button type="button" className="primary" onClick={saveShopName}>Save</button></div></label></div></div>
            <h3>Statements & Data</h3>
            <div className="settings-card" style={{ marginTop: 10 }}>
              <div className="settings-row"><div><b>Full ledger statement</b><small>Download PDF</small></div><button className="secondary" onClick={fullStatementPdf}><FileDown size={14}/> Full PDF</button></div>
              <div className="settings-row"><div><b>Sync data</b><small>Reload & rollover past unpaid orders</small></div><button className="secondary" onClick={() => { void load(); notify('Synced') }}><RefreshCw size={14}/> Sync</button></div>
            </div>
            <h3>Preferences</h3>
            <div className="settings-card" style={{ marginTop: 10 }}>
              <div className="settings-row"><div><b>Appearance</b><small>{theme === 'light' ? 'Light mode' : 'Dark mode'}</small></div><button className="secondary" onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}>{theme === 'light' ? 'Dark' : 'Light'}</button></div>
              <div className="settings-row"><div><b>Show cleared accounts</b><small>Display cleared accounts</small></div><button className="secondary" onClick={() => setShowCleared(!showCleared)}>{showCleared ? 'On' : 'Off'}</button></div>
            </div>
            <button className="btn-danger" onClick={signOut}><LogOut size={16}/> Sign out</button>
          </>
        ) : tab === 'orders' ? (
          <>
            <header>
              <div><div className="eyebrow">{shopName.toUpperCase()} · DAILY ORDERS</div><h1>Orders</h1></div>
              {!viewer && <button className="primary addtop" onClick={openNewOrder}><Plus size={16}/> New order</button>}
            </header>
            {error&&<div className="notice error">{error}<button onClick={()=>setError('')}><X size={14}/></button></div>}
            <section className="toolbar">
              <div className="search"><Search size={16}/><input placeholder="Search orders or parts" value={search} onChange={e=>setSearch(e.target.value)}/></div>
              <button className="secondary" onClick={()=>void load()}><RefreshCw size={15}/></button>
            </section>
            {ordersByDay.length === 0 ? (
              <div className="empty"><ClipboardList size={28}/><h3>No daily orders yet</h3><p>Create today&apos;s orders here. Paid orders stay as receipts; unpaid orders move to Customer.</p>{!viewer && <button className="primary" onClick={openNewOrder}><Plus size={16}/> Create order</button>}</div>
            ) : ordersByDay.map(([dayKey, dayOrders]) => (
              <div className="day-group" key={dayKey}>
                <div className="day-head"><span>{eatDayLabel(dayKey)}</span><span>{dayOrders.length} {dayOrders.length === 1 ? 'order' : 'orders'}</span></div>
                {dayOrders.map((ord, idx) => {
                  const statusLabel = ord.status === 'paid' ? 'Paid' : ord.status === 'partial' ? 'Partial' : ord.status === 'rolled_over' ? 'Moved to Customer' : 'Unpaid'
                  return (
                    <div className="order-card" key={ord.id}>
                      <div className="order-top">
                        <div>
                          <div className="order-title"><b>Order {dayOrders.length - idx}</b><span>·</span><b>{ord.customer_name}</b><span className={`order-pill ${ord.status}`}>{statusLabel}</span></div>
                          <div className="order-meta">{ord.summary}</div>
                          <div className="order-meta"><Clock3 size={11}/> {dateTime(ord.occurred_at)}{ord.receipt_no ? ` · ${ord.receipt_no}` : ''}</div>
                        </div>
                        <div style={{ textAlign: 'right' }}>
                          <strong>{money(Number(ord.total_amount))}</strong>
                          {Number(ord.amount_paid) > 0 && <div className="order-meta">Paid: {money(Number(ord.amount_paid))}</div>}
                        </div>
                      </div>
                      <div className="order-actions">
                        {!viewer && ord.status !== 'paid' && <button type="button" className="secondary" disabled={busy} onClick={()=>void markOrderPaid(ord)}><CheckCircle2 size={13}/> Mark paid</button>}
                        {!viewer && !ord.rolled_to_debt_tx_id && ord.status !== 'paid' && <button type="button" className="secondary" disabled={busy} onClick={()=>void moveOrderToDebt(ord)}><ArrowUpRight size={13}/> Move to Customer</button>}
                        <button type="button" className="secondary" onClick={()=>orderReceiptPdf(ord)}><Receipt size={13}/> Receipt PDF</button>
                        {!viewer && <button type="button" className="iconbtn danger-icon" aria-label="Delete order" onClick={()=>requestDelete({ type:'order', order:ord })}><Trash2 size={14}/></button>}
                      </div>
                    </div>
                  )
                })}
              </div>
            ))}
          </>
        ) : (
          <>
            <header>
              <div><div className="eyebrow">{shopName.toUpperCase()} · {tab==='all'?'DASHBOARD':tab==='owed_to_me'?'CUSTOMER':'SUPPLIER'}</div><h1>{tab==='all'?'Overview':tab==='owed_to_me'?'Customer':'Supplier'}</h1></div>
              {!viewer && <button className="primary addtop" onClick={openNewParty}><Plus size={16}/> New</button>}
            </header>
            {error&&<div className="notice error">{error}<button onClick={()=>setError('')}><X size={14}/></button></div>}
            {viewer&&<div className="notice">Read-only viewing access.</div>}
            <section className="stats">
              {tab === 'all' && (<><div className="stat"><span>Customer</span><strong className="green">{money(totals.in)}</strong><small>Outstanding</small></div><div className="stat"><span>Supplier</span><strong className="red">{money(totals.out)}</strong><small>Payables</small></div><div className="stat"><span>Net</span><strong>{money(totals.in - totals.out)}</strong><small>Balance</small></div></>)}
              {tab === 'owed_to_me' && <div className="stat"><span>Customer total</span><strong className="green">{money(totals.in)}</strong><small>{tabCount} accounts</small></div>}
              {tab === 'i_owe' && <div className="stat"><span>Supplier total</span><strong className="red">{money(totals.out)}</strong><small>{tabCount} accounts</small></div>}
            </section>
            {tab === 'all' && parties.length > 0 && <div className="full-stmt-bar"><button type="button" className="secondary" onClick={fullStatementPdf}><FileDown size={14}/> Full statement</button></div>}
            <section className="toolbar"><div className="search"><Search size={16}/><input placeholder="Search people or phone" value={search} onChange={e=>setSearch(e.target.value)}/></div><button className="secondary" onClick={()=>void load()}><RefreshCw size={15}/></button></section>
            <div className="accounts-head">
              <button type="button" className="accounts-toggle" onClick={()=>setAccountsOpen(o=>!o)} aria-expanded={accountsOpen}>{accountsOpen?<ChevronDown size={16}/>:<ChevronRight size={16}/>}<span>{tab==='owed_to_me'?'Customer accounts':tab==='i_owe'?'Supplier accounts':'Customer & supplier accounts'}</span></button>
              <span className="accounts-meta">{filtered.length} · {accountsOpen?'Collapse':'Expand'}</span>
            </div>
            {accountsOpen && (
              <section className="list">
                {filtered.length===0?(<div className="empty"><Users size={28}/><h3>No accounts yet</h3>{!viewer&&<button className="primary" onClick={openNewParty}><Plus size={16}/> Add account</button>}</div>):filtered.map(p=>{
                  const pTxs = txs.filter(t=>t.party_id===p.id), b=Number(balances[p.id]||0), isCleared = b <= 0 && pTxs.some(t=>!isTxCancelled(t))
                  return (
                    <div className="partyrow" key={p.id} onClick={()=>setSelected(p.id)}>
                      <div className="personicon">{p.name.slice(0,1).toUpperCase()}</div>
                      <div className="personmeta"><b>{p.name}</b><span>{p.direction==='owed_to_me'?'Customer':'Supplier'}{p.phone?` · ${p.phone}`:''}</span><small>{pTxs.length} entries</small></div>
                      <div className="rowbalance">
                        {isCleared?<><b className="green">{money(Number(settledTotals[p.id]||0))}</b><span className="cleared">CLEARED</span></>:<><b className="red">{money(Math.max(0,b))}</b><span className="pending">OUTSTANDING</span></>}
                        {!viewer && (
                          <div className="party-actions-inline" onClick={e=>e.stopPropagation()}>
                            <button type="button" className="iconbtn danger-icon" aria-label="Delete account" onClick={()=>requestDelete({ type:'party', party:p })}><Trash2 size={14}/></button>
                          </div>
                        )}
                      </div>
                    </div>
                  )
                })}
              </section>
            )}
          </>
        )}
        <footer><span>{shopName} · Debtbook</span><span>EAT (UTC+3)</span></footer>
      </main>
            <nav className="bottomnav">
        <button className={tab==='all'?'nav active':'nav'} onClick={()=>setTab('all')}><Wallet size={19}/><span>Overview</span></button>
        <button className={tab==='orders'?'nav active':'nav'} onClick={()=>setTab('orders')}><ClipboardList size={19}/><span>Orders</span></button>
        <button className={tab==='owed_to_me'?'nav active':'nav'} onClick={()=>setTab('owed_to_me')}><ArrowDownLeft size={19}/><span>Customer</span></button>
        <button className={tab==='i_owe'?'nav active':'nav'} onClick={()=>setTab('i_owe')}><ArrowUpRight size={19}/><span>Supplier</span></button>
      </nav>

      {active&&(
        <div className="drawerback" onClick={()=>setSelected(null)}>
          <section className="drawer" onClick={e=>e.stopPropagation()}>
            <div className="drawertop">
              <div><div className="eyebrow">{active.direction==='owed_to_me'?'CUSTOMER':'SUPPLIER'}</div><h2>{active.name}</h2><span className="muted">{active.phone||'No phone'}{active.notes?` · ${active.notes}`:''}</span></div>
              <div style={{display:'flex',gap:6}}>
                {!viewer&&<button className="iconbtn" onClick={()=>openEditParty(active)}><Pencil size={16}/></button>}
                {!viewer&&<button className="iconbtn danger-icon" aria-label="Delete account" onClick={()=>requestDelete({ type:'party', party:active })}><Trash2 size={16}/></button>}
                <button className="iconbtn" onClick={()=>setSelected(null)}><X/></button>
              </div>
            </div>
            <div className="balancecard">
              {activeBalance<=0 && activeNonCancelledTx.length>0?(<><span className="muted">Cleared amount</span><strong className="green">{money(activeSettled)}</strong><span className="cleared">CLEARED</span></>):(<><span className="muted">Current balance</span><strong>{money(Math.max(0,activeBalance))}</strong><span className="pending">OUTSTANDING</span></>)}
            </div>
            <div className="actions">
              {!viewer&&(<><button className="primary" onClick={()=>openNewTx('debt')}><Plus size={16}/> Add debt / items</button><button className="secondary" onClick={()=>openNewTx('payment')}><ArrowDownLeft size={16}/> Record payment</button></>)}
              <button className="secondary" onClick={()=>receipt(active,activeTx,activeBalance)}><FileDown size={16}/> Statement PDF</button>
              <button className="secondary" onClick={fullStatementPdf}><FileDown size={16}/> Full PDF</button>
            </div>
            <button type="button" className="history-head" onClick={()=>setHistoryOpen(o=>!o)} aria-expanded={historyOpen}>
              <span className="history-head-left">{historyOpen?<ChevronDown size={16}/>:<ChevronRight size={16}/>}<h3>Account history</h3></span>
              <span className="history-count">{activeTx.length} entries</span>
            </button>
            {historyOpen && (
              <div className="history">
                {activeTx.length===0?<p className="muted">No transactions yet.</p>:activeTx.map(t=>{
                  const cancelled = isTxCancelled(t)
                  return (
                    <div className={`txrow${cancelled?' cancelled':''}`} key={t.id}>
                      <div className="txicon">{t.kind==='debt'?<ArrowUpRight size={16}/>:<ArrowDownLeft size={16}/>}</div>
                      <div className="txdesc"><b>{t.description}</b>{cancelled&&<span className="cancel-badge">CANCELLED</span>}<span><Clock3 size={12}/> {dateTime(t.occurred_at)}</span></div>
                      <div className="txright"><strong className={t.kind==='debt'?'red':'green'}>{t.kind==='debt'?'+':'−'}{money(Number(t.amount))}</strong>{!viewer&&(<div className="txactions">{t.kind==='debt'&&<button type="button" className="iconbtn" disabled={busy} onClick={()=>void toggleCancelDebt(t)}>{cancelled?<RotateCcw size={13}/>:<Ban size={13}/>}</button>}<button type="button" className="iconbtn" onClick={()=>openEditTx(t)}><Pencil size={13}/></button><button type="button" className="iconbtn danger-icon" onClick={()=>requestDelete({ type:'tx', tx:t })}><Trash2 size={13}/></button></div>)}</div>
                    </div>
                  )
                })}
              </div>
            )}
            <div className="drawerfoot"><span>Created {dateTime(active.created_at)}</span><button className="secondary" onClick={()=>receipt(active,activeTx,activeBalance)}>Download</button></div>
          </section>
        </div>
      )}

      {modal&&(
        <div className="modalback" onClick={()=>{setModal(null);setEditingTx(null);setDeleteTarget(null);setError('');setPartSuggestOpen(false);setProfileSuggestOpen(false)}}>
          <form className="modal" onSubmit={e=>{e.preventDefault();if(modal==='confirm_delete')void confirmDelete();else if(modal==='party')void createParty(e);else if(modal==='edit_party')void savePartyEdit(e);else void saveTransaction(e)}} onClick={e=>e.stopPropagation()}>
            <div className="modalhead">
              <h2>
                {modal==='confirm_delete'?'Confirm deletion':
                 modal==='party'?'Create account':
                 modal==='edit_party'?'Edit account':
                 modal==='order'?'New daily order':
                 modal==='edit_tx'?'Edit record':
                 modal==='debt'?'Add debt / items':'Record payment'}
              </h2>
              <button type="button" className="iconbtn" onClick={()=>{setModal(null);setEditingTx(null);setDeleteTarget(null)}}><X/></button>
            </div>
            <div className="modal-body">
              {modal==='confirm_delete' && deleteTarget ? (
                <div className="confirm-card">
                  <b>
                    {deleteTarget.type==='party' ? `Delete "${deleteTarget.party.name}"?` :
                     deleteTarget.type==='order' ? `Delete order for "${deleteTarget.order.customer_name}"?` :
                     `Delete ${deleteTarget.tx.kind} entry?`}
                  </b>
                  <span>
                    {deleteTarget.type==='party' ? 'This removes the account and all of its transactions.' :
                     deleteTarget.type==='order' ? `${money(Number(deleteTarget.order.total_amount))} · ${deleteTarget.order.summary}` :
                     `${money(Number(deleteTarget.tx.amount))} · ${deleteTarget.tx.description}`}
                  </span>
                </div>
              ) : (modal==='party' || modal==='edit_party')?(
                <>
                  <div className="combo-wrap"><label>Name</label><div className="combo-row"><input required value={partyName} onFocus={()=>{if(modal==='party'&&savedProfiles.length>0)setProfileSuggestOpen(true)}} onChange={e=>{setPartyName(e.target.value);if(modal==='party')setProfileSuggestOpen(true)}}/>{modal==='party'&&savedProfiles.length>0&&<button type="button" className="iconbtn" onClick={()=>setProfileSuggestOpen(o=>!o)}><History size={16}/></button>}</div>{modal==='party'&&profileSuggestOpen&&profileSuggestions.length>0&&<div className="combo-menu">{profileSuggestions.map(sp=><button type="button" key={sp.id} className="combo-item" onClick={()=>applySavedProfile(sp)}><span>{sp.name}</span><small>{sp.phone||'Saved'}</small></button>)}</div>}</div>
                  <label>Phone<input value={phone} onChange={e=>setPhone(e.target.value)} placeholder="07…"/></label>
                  <label>Type<select value={direction} onChange={e=>setDirection(e.target.value as any)}><option value="owed_to_me">Customer</option><option value="i_owe">Supplier</option></select></label>
                  <label>Notes<input value={partyNotes} onChange={e=>setPartyNotes(e.target.value)} placeholder="Vehicle / shop notes"/></label>
                </>
              ):(
                <>
                  {modal==='order'&&(
                    <>
                      <div className="combo-wrap"><label>Customer name</label><div className="combo-row"><input required value={orderCustomer} onFocus={()=>{if(savedProfiles.length>0)setProfileSuggestOpen(true)}} onChange={e=>{setOrderCustomer(e.target.value);setOrderPartyId('');setProfileSuggestOpen(true)}} placeholder="e.g. Allan Auto"/>{savedProfiles.length>0&&<button type="button" className="iconbtn" onClick={()=>setProfileSuggestOpen(o=>!o)}><History size={16}/></button>}</div>{profileSuggestOpen&&profileSuggestions.length>0&&<div className="combo-menu">{profileSuggestions.map(sp=><button type="button" key={sp.id} className="combo-item" onClick={()=>applySavedProfile(sp)}><span>{sp.name}</span><small>{sp.phone||'Customer'}</small></button>)}</div>}</div>
                      <label>Phone (optional)<input value={orderPhone} onChange={e=>setOrderPhone(e.target.value)} placeholder="07…"/></label>
                      <div className="calc-grid">
                        <label>Payment status<select value={orderPayStatus} onChange={e=>setOrderPayStatus(e.target.value as any)}><option value="unpaid">Unpaid (same-day / rollover)</option><option value="paid">Paid same day (Receipt)</option><option value="partial">Partial payment today</option></select></label>
                        <label>Method<select value={orderPayMethod} onChange={e=>setOrderPayMethod(e.target.value as any)}><option value="cash">Cash</option><option value="mpesa">M-Pesa</option><option value="bank">Bank</option></select></label>
                      </div>
                      {orderPayStatus==='partial'&&<label>Paid today (KES)<input type="number" min="0" step="0.01" value={orderPaidAmount} onChange={e=>setOrderPaidAmount(e.target.value)} placeholder="2000"/></label>}
                    </>
                  )}
                  {(modal==='debt'||modal==='order')&&(<div className="mode-switch"><button type="button" className={`mode-btn${entryMode==='parts'?' active':''}`} onClick={()=>setEntryMode('parts')}>Unit calculator</button><button type="button" className={`mode-btn${entryMode==='manual'?' active':''}`} onClick={()=>setEntryMode('manual')}>Manual entry</button></div>)}
                  {(modal==='debt'||modal==='order')&&entryMode==='parts'?(
                    <>
                      <div className="combo-wrap"><label>Part name</label><div className="combo-row"><input value={partName} onFocus={()=>{if(savedParts.length>0)setPartSuggestOpen(true)}} onChange={e=>{setPartName(e.target.value);setPartSuggestOpen(true)}} placeholder="e.g. Ignition coils"/>{savedParts.length>0&&<button type="button" className="iconbtn" onClick={()=>setPartSuggestOpen(o=>!o)}><History size={16}/></button>}</div>{partSuggestOpen&&partSuggestions.length>0&&<div className="combo-menu">{partSuggestions.map(name=><button type="button" key={name} className="combo-item" onClick={()=>{setPartName(name);setPartSuggestOpen(false)}}><span>{name}</span><small>Saved</small></button>)}</div>}</div>
                      <div className="calc-grid"><label>Qty<input type="number" min="1" step="1" value={qty} onChange={e=>setQty(e.target.value)}/></label><label>Unit price (KES)<input type="number" min="0.01" step="0.01" value={unitPrice} onChange={e=>setUnitPrice(e.target.value)}/></label></div>
                      <button type="button" className="secondary full" onClick={addPartToOrder}><Plus size={14}/> Add item to order</button>
                      {orderItems.length>0&&(<div className="settings-card order-cart-scroll">{orderItems.map(item=>(<div className="settings-row" key={item.id}><div><b>{item.partName}</b><small>{item.qty} × {money(item.unitPrice)} = {money(item.qty*item.unitPrice)}</small></div><button type="button" className="iconbtn danger-icon" onClick={()=>removeOrderItem(item.id)}><Trash2 size={14}/></button></div>))}</div>)}
                      <div className="calc-total"><span className="muted">Total</span><strong>{money(Number(amount)||0)}</strong></div>
                    </>
                  ):(<label>Amount (KES)<input required type="number" min="0.01" step="0.01" value={amount} onChange={e=>setAmount(e.target.value)}/></label>)}
                  <label>Date & time<input required type="datetime-local" value={txDate} onChange={e=>setTxDate(e.target.value)}/></label>
                  <label>Summary / notes<textarea value={description} onChange={e=>setDescription(e.target.value)}/></label>
                  {hasEditChange&&editingTx&&<label className="checkboxrow"><input type="checkbox" checked={keepHistory} onChange={e=>setKeepHistory(e.target.checked)}/><span>Keep previous amount/date in note</span></label>}
                </>
              )}
              {error&&<p className="error">{error}</p>}
            </div>
            <div className="modal-footer">
              {modal==='confirm_delete'?(
                <div className="modal-split">
                  <button type="button" className="secondary full" disabled={busy} onClick={()=>{setModal(null);setDeleteTarget(null)}}>Cancel</button>
                  <button type="submit" className="btn-danger" disabled={busy}>{busy?'Deleting…':'Delete'}</button>
                </div>
              ):modal==='edit_tx'&&editingTx?(
                <div className="modal-split">
                  {editingTx.kind==='debt'?<button type="button" className="secondary full" disabled={busy} onClick={()=>void toggleCancelDebt(editingTx)}>{isTxCancelled(editingTx)?<><RotateCcw size={15}/> Restore</>:<><Ban size={15}/> Cancel</>}</button>:<button type="button" className="btn-danger" disabled={busy} onClick={()=>requestDelete({ type:'tx', tx:editingTx })}><Trash2 size={15}/> Delete</button>}
                  <button type="submit" className="primary full" disabled={busy}>{busy?'Saving…':'Save changes'}</button>
                </div>
              ):(
                <button type="submit" className="primary full" disabled={busy}>{busy?'Saving…':modal==='party'?'Create account':modal==='edit_party'?'Save account':modal==='order'?'Save order':modal==='payment'?'Save payment':'Add to running debt'}</button>
              )}
            </div>
          </form>
        </div>
      )}
      {toast&&<div className="toast">{toast}</div>}
    </div>
  )
}
