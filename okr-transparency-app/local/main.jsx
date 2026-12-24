import React,{useState,useEffect,useLayoutEffect,useRef} from 'react'
import {Bootstrap,current,periods as savedQuarters,load,send,poll as checkNews,saveDraft,flushDrafts,dropDrafts,useDraftBody,Translations,useTranslations} from './client'
import {CheckCircle2,TriangleAlert,X,MessageSquareText} from 'lucide-react'
import {Studio,Overlay,scopeOf} from './views.jsx'
import {Local,routeMap} from './local'
import {AppShell} from '@/components/app-shell'
import {allowsOkrEdits,allowsProgressUpdates} from '@/lib/period-stages'
import {quarterStatusOf} from '@/app/my/quarter'
import {useLanguage} from '@/components/language'
import {Archive} from './Archive'

import Engineering from './Engineering'
import Team from './Team'
import MyActions from './MyActions'
import MapView from './MapView'
import {Statistics,SearchPage} from './Secondary'

import Planner from './Planner'
import Monthly from './Monthly.jsx'
import {QuarterControl} from './Quarter.jsx'
import {basisOf,canConfirm,canFill,changedSince,due,initialPeriod,periodKey,periodName,memberTeams,teamMembers,admin,months,byId,project,canWrite,leads,scopeTeam,needsTeam,monthStart,presentMonth,reporterOf,reportingMonth,withReportsOf} from './model.mjs'
// Plans change from the current month on. The month whose progress is due can still be the one before, see `latest`.
const startMonth=presentMonth
const reportedMonth=db=>!db.archive&&allowsProgressUpdates(db.stage)?reportingMonth(db.period):startMonth(db)
const planChanges=['new','personal','edit','transfer','claim','pick','place','assign']
const baseFilter={q:'',org:'',owner:'',group:'',status:'all'}
function readView(key){
  try{return JSON.parse(sessionStorage.getItem(key)||localStorage.getItem(key)||'{}')||{}}
  catch{return {}}
}
// Older issues remain actionable without creating a KR or report in the new quarter.
function priorOpen(periods,period,db,month,actor,teams){
  const result=[],resolved=new Set()
  for(const id of periods.filter(q=>q<=period).sort().reverse()){
    const data=id===period?db:load(id)
    if(!data||data.archive)continue
    for(const e of data.events)if(e.resolvedPrior&&(id!==period||e.month<=month))resolved.add(e.resolvedPrior)
    if(id===period)continue
    const snapshot=project(data,3)
    for(const g of [...snapshot.rows,...snapshot.personalRows]){
      const past={...g,stage:'closing'}
      if(!canConfirm(past,teams,actor)&&!canWrite(past,actor))continue
      for(const issue of g.issues){
        const key=[id,data.generation||0,issue.id].join('/')
        if(!resolved.has(key))result.push({key,period:id,issue,g,mayResolve:canConfirm(past,teams,actor)})
      }
    }
  }
  return result
}
/** The rows a page or a form works on. `month` is the month of the plan, `reportMonth` the one its progress is for. */
function rowsOf(scope,view,month,reportMonth=month){
  const {actor}=scope
  const base={...view,latestMonth:startMonth(scope.db),month,reportMonth,allPersonal:view.personalRows,
    personalRows:view.personalRows.filter(g=>g.owner===actor),
    publishedPersonal:view.personalRows.filter(r=>r.owner!==actor&&byId(view.teams,r.team)?.lead===actor)}
  return {...base,...scopeOf({...scope,...base})}
}
function App(){
  const [temporary,setTemporary]=useState(false)
  const [periods,setPeriods]=useState(savedQuarters)
  const catalog=current().catalog
  const [db,setDb]=useState(()=>load(current().period))
  const period=db.period||initialPeriod
  const dataKey=periodKey(period)
  const periodLabel=periodName(period)
  const calendarMonth=(n,quarter=period)=>3*(Number(quarter.at(-1))-1)+n
  const viewKey=dataKey+'.view.'+current().actor
  const [initial]=useState(()=>{
    const q=new URLSearchParams(location.search),prev=readView(viewKey)
    const setup=location.pathname==='/my/setup'
    const page=Object.keys(routeMap).find(k=>routeMap[k]===location.pathname)||'my'
    const n=Number(q.get("month"))-calendarMonth(1)+1
    const picked=q.get('tab')==='monthly'||q.has('month')
    const month=months.includes(n)?n:picked?reportedMonth(db):startMonth(db)
    const v=project(db,month)
    const preferred=v.teams.filter(t=>t.id!=='eng'&&t.lead===current().actor)
    const previous=byId(v.teams,prev.unit)
    const team=v.teams.find(t=>[t.id,t.name].includes(q.get("team")))||
      (current().isAdmin||preferred.includes(previous)?previous:null)||preferred[0]||memberTeams(v,current().actor)[0]||v.teams.find(t=>t.parent==='eng')
    return {...prev,setup,page,unit:team?.id,month,
      filters:{master:{...baseFilter,org:q.get('group')||''},team:baseFilter,map:{mapTeam:q.get('team')?team?.id:'',personalScope:q.has('scope')?q.get('scope')==='team':undefined},my:{...baseFilter,recent:q.get('sort')==='recent',actionTab:q.get('view')||({fill:'followup',review:'draftPlans'})[q.get('filter')]||prev.filters?.my?.actionTab}},
      statsTeam:q.get('team')?team?.id:'',search:{q:q.get('q')||'',kind:q.get('type')||'',health:q.get('confidence')||'',status:q.get('status')||'',team:q.get('team')?team?.id:''},
      detail:q.get('detail')||q.get('edit'),editing:q.has('edit'),tab:picked?'monthly':'plan'}
  })
  const [planning,setPlanning]=useState(()=>{
    if(!initial.setup||!allowsOkrEdits(db.stage))return null
    const v=project(db,initial.month)
    const units=memberTeams(v,current().actor).filter(t=>teamMembers(v,t.id).includes(current().actor))
    const unit=byId(units,initial.unit)||units[0]
    return unit?{unit:unit.id,personal:true}:null
  })
  const [page,setPage]=useState(initial.page||'master')
  const [unit,setUnit]=useState(initial.unit||db.startTeams?.find(t=>t.parent==='eng')?.id||'hw')
  const [month,setMonth]=useState(initial.month)
  const [actor,setActor]=useState(current().actor)
  const [modal,setModal]=useState(()=>initial.detail&&byId(project(db,initial.month).all,initial.detail)?{kind:initial.editing?'quick':'detail',id:initial.detail}:null)
  const [toast,setToast]=useState(null)
  const [filters,setFilters]=useState(initial.filters||{master:baseFilter,team:baseFilter})
  const [tab,setTab]=useState(initial.tab||'plan')
  // The tab to go back to after a meeting.
  const [returnTo,setReturnTo]=useState(''), meeting=!!returnTo
  const switchingRef=useRef(false)
  const [switching,setSwitching]=useState(false)
  const [activeEditor,setActiveEditor]=useState(null)
  const {lang,choose}=useLanguage(), english=lang==='en'
  const setEnglish=value=>choose(value?'en':'zh')
  // My actions also lists what is still open from earlier quarters.
  const shownQuarters=[db,...page==='my'?periods.filter(id=>id<period).map(load).filter(q=>q&&!q.archive):[]]
  const {tr,source}=useTranslations(shownQuarters,lang)
  useEffect(()=>{document.title=periodLabel+' · Team OKR'+(current().simulated?' · 本地预览':'')},[periodLabel])
  const monthLabel=(n,quarter)=>english?['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][calendarMonth(n,quarter)-1]:calendarMonth(n,quarter)+' 月'
  const [statsTeam,setStatsTeam]=useState(initial.statsTeam||'')
  const [search,setSearch]=useState(initial.search||{})
  useLayoutEffect(()=>{
    history.scrollRestoration='manual'
    window.scrollTo(0,initial.scrollY||0)
  },[initial])
  useEffect(()=>{
    function remember(){
      const value=JSON.stringify({page,planning,unit,month,actor,filters,tab,statsTeam,search,scrollY:window.scrollY})
      // Refresh this tab independently. A newly opened file uses the last active view.
      try{sessionStorage.setItem(viewKey,value)}catch{}
      try{localStorage.setItem(viewKey,value)}catch{}
    }
    remember()
    window.addEventListener('scrollend',remember)
    window.addEventListener('pagehide',remember)
    return ()=>{
      window.removeEventListener('scrollend',remember)
      window.removeEventListener('pagehide',remember)
    }
  },[viewKey,page,planning,unit,month,actor,filters,tab,statsTeam,search])
  const timer=useRef()
  const editScope=JSON.stringify([period,page,unit,actor,month,tab,meeting,!!planning,filters[page]?.status,filters[page]?.actionTab])
  const editing=activeEditor?.scope===editScope?activeEditor.id:''
  const setEditing=id=>setActiveEditor(id?{id,scope:editScope}:null)
  const view=project(db,month,page==='my'?actor:undefined)
  const latestMonth=startMonth(db), thisMonth=latestMonth
  // Nothing moves under an open form or during a meeting, not even when the day changes.
  const settled=!modal&&!editing&&!meeting
  const [reporting,setReporting]=useState(()=>reportedMonth(db))
  if(settled&&reporting!==reportedMonth(db))setReporting(reportedMonth(db))
  // A quarter that stops taking plan changes closes the planner, whichever way the news arrives.
  const drafting=!!planning&&allowsOkrEdits(db.stage)
  if(settled&&tab==='plan'&&!drafting&&month!==latestMonth)setMonth(latestMonth)
  // Unless a month was picked, pages show today's plan with the progress of the month being reported.
  // In the first ten days of a month that is the month before, as nobody can write up a month that has just begun.
  const latest=tab==='plan'&&!drafting
  const dueMonth=latest&&allowsProgressUpdates(db.stage)?Math.min(month,reporting):month
  const asked=dueMonth<month?project(db,dueMonth,page==='my'?actor:undefined):view
  const {teams,rows}=view
  const enabled=new Set(current().people)
  for(const t of new Set([...teams,...asked.teams]))if(t.members)t.members=t.members.filter(n=>enabled.has(n))
  const all=view.all
  const memberUnits=memberTeams(view,actor).filter(t=>teamMembers(view,t.id).includes(actor))
  const manager=current().isAdmin
  const canPlan=manager||db.supervisor
  // Maintaining the master does not include starting, closing or archiving a quarter.
  const canStage=manager||current().simulated&&db.supervisor
  // The CTO and the VPs open quarters. Closing and archiving stay with administrators.
  const canStart=canStage||canPlan
  // A new quarter continues the latest one, so that quarter's list decides who may create it.
  const canCreate=canStage||!!load(periods.filter(id=>!catalog[id]?.archive).at(-1))?.supervisor
  const power={admin:manager,director:!!db.supervisor}
  const editable=allowsOkrEdits(db.stage), reassignable=editable||db.stage==='closing'
  const reportable=allowsProgressUpdates(db.stage)
  const phaseLabel=(english?{setting:'Planning',active:'In progress',closing:'Closing',locked:'Archived'}:{setting:'制定中',active:'进行中',closing:'收尾中',locked:'已归档'})[db.stage]
  async function advance(to){
    const stage=typeof to==='string'?to:({setting:'active',active:'closing',closing:'locked'})[db.stage]
    if(!(canStage||canStart&&db.stage==='setting')||!stage||db.archive)return
    if(!await settleDrafts())return
    const prior=current().calendar.periods.filter(p=>p.id<period&&quarterStatusOf(p)==='active').map(p=>p.shortLabel)
    const free=project(db,1).rows.filter(g=>g.master&&!g.terminated&&needsTeam(g)).length
    const otherDrafts=Object.values(current().drafts).filter(d=>d.body&&Object.keys(d.body).length).length
    const lines=english?[
      otherDrafts&&(otherDrafts===1?'1 unpublished draft':otherDrafts+' unpublished drafts')+' will be kept.',
      stage==='active'&&free&&(free===1?'1 master KR has':free+' master KRs have')+' no team yet. Nobody can report on '+(free===1?'it':'them')+' until a team claims '+(free===1?'it.':'them.'),
      stage==='active'&&prior.length&&prior.join(', ')+' will move to closing: progress can still be added, goals are frozen.',
      {active:'Start this quarter?',closing:'Freeze the plan and allow progress updates only?',locked:'The quarter becomes read-only. Unpublished work is kept as read-only drafts. Archive it?'}[stage]
    ]:[
      otherDrafts&&'有 '+otherDrafts+' 份未发布的草稿，会保留。',
      stage==='active'&&free&&'还有 '+free+' 条总表 KR 没有主责团队，承接前没人能填进展。',
      stage==='active'&&prior.length&&prior.join('、')+' 将同时进入收尾：可以补录进展，目标不能再改。',
      {active:'确认开始执行？',closing:'进入收尾后冻结计划，保留进展补录。确认继续？',locked:'归档后只读。未发布的内容会保留为只读草稿。确认归档？'}[stage]
    ]
    if(!confirm(lines.filter(Boolean).join('\n')))return
    const ok=await mutate({type:'phase',to:stage})
    if(ok?.stale)notify(english?'Someone else just made a change. The quarter has not moved. Check it and try again.':'其他人刚更新了内容，季度状态还没有改变，请核对后再点一次',true)
    else if(ok){setPlanning(null);setModal(null);notify(english?'Quarter updated':'季度状态已更新')}
  }
  // Everything typed so far is saved before the page moves on. Only text the server refuses for good may be given up.
  async function settleDrafts(){
    const open=await flushDrafts()
    if(!open.length)return true
    if(open.some(d=>d.status!=='failed')){notify(english?'Some drafts are not saved yet. Open them first.':'有草稿还没保存，请先处理再继续',true);return false}
    if(!confirm((english?'A draft can no longer be saved: ':'有草稿已无法保存：')+open[0].error.message+(english?'\nDiscard it and continue?':'\n放弃这份草稿并继续？')))return false
    dropDrafts(open)
    return true
  }
  // Whoever leads the team this month plans it, whatever is entered for later or was true before.
  const today=month===thisMonth?teams:project(db,thisMonth).teams
  const home=teams.find(t=>leads(teams,actor,t.id)&&leads(today,actor,t.id))
  const team=byId(teams,unit)||byId(teams,byId(view.orgTeams,unit)?.mergedInto)
  const tl=leads(teams,actor,unit)&&leads(today,actor,unit)
  const master=page==='master'
  const people=current().people.filter(n=>n!==admin)
  const drafts=useDraftBody('progress:'+dueMonth)

  function setDrafts(next){
    if(switchingRef.current||period!==current().period)return
    // Someone may have typed since this page was drawn, here or in another tab.
    const value=typeof next==='function'?next(current().drafts['progress:'+dueMonth]?.body||{}):next
    saveDraft('progress',unit,dueMonth,value)
  }
  function notify(text,error=false){
    clearTimeout(timer.current)
    setToast({text,error})
    timer.current=setTimeout(()=>setToast(null),error?6000:3600)
  }
  function setFilter(patch){
    setFilters(prev=>({...prev,[page]:{...baseFilter,...prev[page],...patch}}))
  }
  const lastRoute=useRef('')
  useEffect(()=>{
    const q=new URLSearchParams({period})
    if(page==='team'&&team)q.set("team",team.name)
    if(page==='map'){if(filters.map?.mapTeam)q.set('team',filters.map.mapTeam);if(filters.map?.personalScope!=null)q.set('scope',filters.map.personalScope?'team':'engineering')}
    if(page==='stats'&&statsTeam)q.set('team',statsTeam)
    if(page==='my'&&filters.my?.recent)q.set('sort','recent')
    if(page==='my'&&filters.my?.actionTab)q.set('view',filters.my.actionTab)
    if(page==='search'){if(search.q)q.set('q',search.q);if(search.team)q.set('team',search.team);if(search.kind)q.set('type',search.kind);if(search.health)q.set('confidence',search.health);if(search.status)q.set('status',search.status)}
    if(page==='master'&&filters.master?.org)q.set('group',filters.master.org)
    if(tab==='monthly'){q.set("tab","monthly");q.set("month",String(calendarMonth(month)))}
    if(modal?.kind==="detail"||modal?.kind==="quick")q.set(modal.kind==="detail"?"detail":"edit",modal.id)
    if(planning?.personal)q.set('team',planning.unit)
    const next=(planning?.personal?'/my/setup':routeMap[page])+'?'+q
    const key=[page,period,planning?.personal,page==='team'?unit:'',modal?.kind==='detail'?modal.id:''].join('/')
    if(location.pathname+location.search!==next)history[lastRoute.current&&lastRoute.current!==key?'pushState':'replaceState'](null,'',next)
    lastRoute.current=key
  },[page,unit,period,month,tab,filters,search,statsTeam,modal,planning])
  useEffect(()=>{
    async function back(){
      await Promise.race([flushDrafts(),new Promise(resolve=>setTimeout(resolve,3000))])
      location.reload()
    }
    window.addEventListener('popstate',back)

    return ()=>window.removeEventListener('popstate',back)
  },[])
  function chooseTeam(id){
    setUnit(id)
    setFilters(prev=>({...prev,team:baseFilter}))
  }
  // Naming a month: from the latest progress that is the month being reported.
  function showMonth(){
    if(latest)setMonth(dueMonth)
    setTab('monthly')
  }
  function setMeeting(on){
    if(on)setReturnTo(tab)
    else if(meeting){setReturnTo('');setTab(returnTo)}
  }
  function go(dest=page,options={}){
    setEditing('');setMeeting(false)
    if(options.monthly)showMonth()
    if(dest==='search')setFilters(prev=>({...prev,search:{...baseFilter,archiveRecord:options.record||''}}))
    if(dest==='team'&&options.team){
      chooseTeam(options.team)
      if(options.status)setFilters(prev=>({...prev,team:{...baseFilter,status:options.status}}))
    }
    if(dest==='master'&&options.org!==undefined){
      setFilters(prev=>({...prev,master:{...baseFilter,org:options.org,status:options.status||'all'}}))
    }
    setPlanning(null);setPage(dest);setModal(null)
    window.scrollTo(0,0)
  }
  async function switchActor(a){
    if(!current().simulated||switchingRef.current)return
    try{await send({type:'login',period,name:a})}catch(e){notify(e.message,true);return}
    refresh()
    setActor(a)
    setModal(null);setTab('plan');setStatsTeam('');setSearch({})
    setFilters({master:baseFilter,team:baseFilter})
    const lead=teams.find(t=>leads(teams,a,t.id))
    const personal=rows.find(g=>canWrite(g,a)&&scopeTeam(g)!=='waiting'&&g.team!=='eng')
    const anyTerm=months.flatMap(m=>project(db,m).teams).find(t=>t.lead===a&&t.id!=='eng')
    const suggested=rows.find(g=>canWrite(g,a)&&needsTeam(g))?.suggest
    const dest=a===admin||a===byId(teams,'eng')?.lead?teams.find(t=>t.parent==='eng')?.id:lead?.id||anyTerm?.id||personal?.team||suggested||memberTeams(view,a)[0]?.id||'eng'
    setUnit(dest)
    go(a===admin||byId(teams,'eng')?.lead===a?'master':lead?'team':'my')
  }
  // `reports` opens the quarter on the updates still due for that month.
  async function switchQuarter(id,create=false,reports=0){
    if(switchingRef.current)return
    switchingRef.current=true
    setSwitching(true)
    try{await loadQuarter(id,create,reports)}
    finally{switchingRef.current=false;setSwitching(false)}
  }
  async function loadQuarter(id,create,reports){
    if(!await settleDrafts())return
    const info=current().calendar.periods.find(p=>p.id===id)
    if(!create&&info?.source!=='workspace'){
      if(!info)return
      const path=routeMap[page]
      const q=new URLSearchParams({period:id})
      if(path==='/search'){if(search.q)q.set('q',search.q);if(search.kind&&search.kind!=='unset')q.set('type',search.kind);if(search.health&&search.health!=='unset')q.set('confidence',search.health)}
      const unitId=page==='stats'?statsTeam:page==='search'?search.team:page==='team'?unit:''
      const previous=byId(teams,unitId)
      if(previous&&path!=='/engineering')q.set('team',previous.name)
      location.assign(path+'?'+q)
      await new Promise(resolve=>window.addEventListener('pagehide',resolve,{once:true}))
      return
    }
    if(create&&!canCreate)return
    try{
      let target=load(id)
      if(create){
        if(target){setPeriods(savedQuarters());notify(english?'This quarter already exists. Switch to it instead.':'这个季度已经存在，请直接切换',true);return}
        if(id<=Object.keys(catalog).filter(q=>catalog[q].archive).sort().at(-1)){notify(english?'Earlier quarters are read-only.':'历史季度保留只读',true);return}
        await send({type:'create',id,actor,period,month})
        setPeriods(savedQuarters())
      }else{await send({type:'load',period:id})}
      target=load(id)
      if(!target||current().period!==id)throw Error(english?'The quarter did not load. Try again.':'季度未同步，请重试')
      sessionStorage.setItem('lab.period',id)
      if(id===period){setModal(null);return}
      const m=reports||startMonth(target)
      const lookup=project(target,m)
      const nextUnit=lookup.teams.find(t=>leads(lookup.teams,actor,t.id))||memberTeams(lookup,actor)[0]||byId(lookup.teams,unit)||lookup.teams.find(t=>t.parent==='eng')||lookup.teams[0]
      setDb(target);setMonth(m);setUnit(nextUnit.id)
      setEditing('')
      // Only the CTO, the VPs and administrators have a tab of their own for updates. Everyone else's first tab lists them.
      setFilters({master:baseFilter,team:baseFilter,...(reports?{my:{...baseFilter,actionTab:'updates'}}:{})});setStatsTeam(page==='stats'&&byId(lookup.teams,statsTeam)?statsTeam:'');setSearch(page==='search'?{...search,team:byId(lookup.teams,search.team)?.id||''}:{})
      setTab('plan');setMeeting(false)
      go(create?'master':page);setTab(reports?'monthly':'plan')
      if(create){
        setPlanning({unit:'eng'})
        notify(english?periodName(id)+' created. Add its first objective.':periodName(id)+' 总表已创建，可以填写第一个目标')
      }
    }catch(e){notify(e.message,true)}
  }
  function refresh(){
    setDb(load(period));setPeriods(savedQuarters())
  }
  const modalRef=useRef(modal)
  useEffect(()=>{modalRef.current=modal})
  // Closes a form only when the very thing it edits has changed. Saving it would put the old values back.
  function closeOutdated(){
    const shown=modalRef.current, data=load(period)
    if(shown?.basis===undefined||basisOf(data,shown.kind,shown.id)===shown.basis)return false
    // What follows from an organization change keeps its own date, so the order of the list does not tell who was last.
    const by=data.events.filter(e=>e.changes?.some(x=>x.id===shown.id)).reduce((x,e)=>!x||e.at>x.at||e.at===x.at&&!e.derived?e:x,null)?.by
    const goal=tr(byId(project(data,3).all,shown.id)?.title||'KR')
    const title=english?'“'+goal+'”':'「'+goal+'」'
    setModal(null)
    notify(english?(by||'Someone else')+' just changed '+title+'. Open it again to see the new version.':(by||'其他人')+' 刚修改了'+title+'，请重新打开，核对后再改',true)
    return true
  }
  async function mutate(payload,onError){
    if(switchingRef.current||period!==current().period)return false
    try{
      const result=await send({actor,period,month,rev:db.rev,...payload})
      refresh()
      return result||true
    }catch(e){
      if(e.code!=='stale'){(onError||(x=>notify(x.message,true)))(e);return false}
      // Someone published in the meantime. Show their version so that trying again can succeed.
      if(await reload())return {stale:true}
      notify(e.message,true)
      return false
    }
  }
  async function reload(){
    try{await send({type:'load',period})}catch{return false}
    if(current().period!==period)return false
    refresh()
    return true
  }
  async function change(request){
    const {action,label,...rest}=request
    if(meeting||!editable&&(!reassignable||action))return false
    // Opened from an earlier month, a change would rewrite months that are already reported.
    if(month<thisMonth&&!planning){
      setMonth(thisMonth)
      notify((english?'Changes apply from ':'调整从')+monthLabel(thisMonth)+(english?'. Check this month, then confirm again.':'起生效，已切换到当月，请核对后再确认'))
      return false
    }
    const ok=await mutate({...rest,action,label,type:'change'})
    if(!ok)return false
    if(ok.stale){
      if(action==='plan'||action==='personal')return ok
      if(!closeOutdated())notify(english?'Someone else just made a change. This page is now up to date. Check it and confirm again.':'其他人刚更新了内容，已刷新到最新，请核对后再确认')
      return false
    }
    setModal(null)
    if(action==='personal'){
      go('my');setFilters(prev=>({...prev,my:{...baseFilter,actionTab:'owned'}}))
    }else if(action==='new'||action==='plan'){
      if(page==='master')setTab('plan')
      setFilter({...baseFilter,collapsed:[],folded:[],metric:''})
    }
    notify(english?'Saved':label+' · 已保存')
    return true
  }
  const priorIssues=page==='my'&&reportable?priorOpen(periods,period,db,month,actor,teams):[]
  async function follow(g,action,issueId,acceptNote){
    if(meeting||!reportable)return
    const ok=await mutate({type:'follow',action,id:g.id,issueId,acceptNote,...(['accept','reopen'].includes(action)?{month:signOffMonth(g)}:{})})
    if(ok)notify(ok.stale?english?'Updated by someone else. Check again.':'其他人刚更新了内容，请核对后再操作':english?'Saved':'已保存')
  }
  async function submit(items){
    let reason=english?'This KR has changed. Check it again.':'记录已变化，请重新核对'
    const result=!meeting&&reportable&&await mutate({type:'report',items,month:dueMonth},e=>{reason=e.message})
    return result?.ok?result:{ok:[],errors:Object.fromEntries(items.map(x=>[x.id,reason]))}
  }
  useEffect(()=>{
    let alive=true,running=false
    async function poll(){
      if(!alive||running||document.hidden||switchingRef.current)return
      running=true
      try{
        const seen=current()
        const result=await checkNews()
        if(!alive||switchingRef.current||seen!==current()||result.version===seen.version&&result.configRevision===seen.configRevision)return
        if(!await reload()||!alive||switchingRef.current)return
        if(planning&&!allowsOkrEdits(load(period).stage)){
          setPlanning(null)
          notify(english?'This quarter no longer takes plan changes. Your draft is under My actions, read-only.':'季度已不能修改计划。草稿保留在「我的行动 · 待发布」，可查看和复制',true)
          return
        }
        if(!planning&&load(period).rev!==db.rev){
          if(!closeOutdated())notify(english?'Updated with changes from someone else':'另一位用户已更新，当前数据已同步')
        }
      }catch(e){if(alive&&e.code!=='offline')notify(e.message,true)}
      finally{running=false}
    }
    const timer=setInterval(poll,15000)
    window.addEventListener('focus',poll)
    return ()=>{alive=false;clearInterval(timer);window.removeEventListener('focus',poll)}
  },[period,planning,db.rev,english])
  const open=(kind,id='',extra={})=>{
    if(switchingRef.current||period!==current().period)return
    if(kind==='identity'&&!current().simulated)return
    if(meeting&&!['detail','person','source','meeting'].includes(kind))return
    if(!editable&&planChanges.includes(kind)&&!(kind==='transfer'&&reassignable))return
    if(planChanges.includes(kind)&&month<thisMonth){
      setMonth(thisMonth)
      notify((english?'Changes apply from ':'计划和人员调整从')+monthLabel(thisMonth)+(english?'':'起生效，已切换到当月'))
    }
    if(!reportable&&['batch','quick'].includes(kind))return
    if(['batch','quick','drafts'].includes(kind))setEditing('')
    if(!planChanges.includes(kind))setToast(null)
    if(kind==='edit'){
      // Plans are written for this month, whatever month is on screen.
      const present=month===thisMonth?view:project(db,thisMonth), item=byId(present.all,id)||byId(all,id)
      if(item?.personal&&!(manager&&item.owner!==actor)){
        if(item.owner!==actor||!teamMembers(present,item.team).includes(actor))return notify(english?'No team access':'无权修改此团队的个人目标',true)
        if(month>thisMonth){
          setMonth(thisMonth)
          notify((english?'Changes apply from ':'计划从')+monthLabel(thisMonth)+(english?'':'起生效，已切换到当月'))
        }
        setModal(null);setPlanning({personal:true,unit:item.team});window.scrollTo(0,0);return
      }
    }
    // Personal OKRs are written for the team someone is in today, too.
    const mine=month===thisMonth?memberUnits:today.filter(t=>t.id!=='eng'&&teamMembers({teams:today},t.id).includes(actor))
    if(kind==='personal'&&!mine.length)return notify(english?'You are not in a team yet. Ask an administrator to add you.':'你还没有加入团队，请联系管理员',true)
    if(kind==='personal'||(kind==='new'&&!extra.support)){
      setModal(null)
      const personal=kind==='personal'
      setPlanning({unit:personal?mine[0].id:extra.unit||unit,personal})
      window.scrollTo(0,0)
      return
    }
    const back=modal&&['recent','meeting','batch','quick','drafts'].includes(modal.kind)?modal:modal?.back
    setModal({kind,id,back,...extra,...(planChanges.includes(kind)?{basis:basisOf(db,kind,id)}:{})})
  }
  const openGoal=id=>open('detail',id)
  const transfer=id=>open('transfer',id)
  function leavePlanner(){
    setPlanning(null)
    window.scrollTo(0,0)
  }
  const asReported=g=>g.reportMonth&&byId(asked.all,g.id)||g
  const mayFill=g=>!!g&&!asReported(g).accepted&&canFill(g,actor,power)
  // Acceptance belongs to the report it is based on. It is given and withdrawn for that month, by whoever answered for it then.
  const signOffMonth=g=>Math.max(g.reportMonth??month,g.accepted?.month||0)
  const maySignOff=g=>{
    if(signOffMonth(g)===month)return canConfirm(g,teams,actor,power)
    const then=asReported(g)
    return then.criteriaKey===g.criteriaKey&&!then.accepted===!g.accepted&&canConfirm(then,asked.teams,actor,power)
  }
  const shown=dueMonth<month?withReportsOf(view,asked,dueMonth):view
  // Someone who leads a team is asked for their own KRs only, not for those they contribute to, as on the page itself.
  const leading=teams.some(t=>t.id!=='eng'&&t.lead===actor)
  const owed=g=>canWrite(g,actor)&&due(g)&&(!leading||reporterOf(g)===actor)
  // Work from finished months stays visible until it is filed. What the page lists already is not repeated.
  const missed=page==='my'&&reportable?months.filter(m=>m<month&&m<=thisMonth).flatMap(m=>{
    const past=m===dueMonth?asked:project(db,m,actor)
    const count=[...past.rows,...past.personalRows].filter(g=>owed(g)&&!(m===dueMonth&&owed(byId(shown.all,g.id)))).length
    return count?[{month:m,count}]:[]
  }):[]
  // The last month of a quarter is written up once the next one has started, when people no longer open its page.
  // As on the administrators' list, whoever had the KR that month is asked, and contributors are not.
  const priorMissed=shownQuarters.filter(q=>q!==db&&q.stage==='closing').flatMap(q=>{
    const m=reportingMonth(q.period), past=project(q,m,actor)
    const count=[...past.rows,...past.personalRows].filter(g=>reporterOf(g)===actor&&canWrite(g,actor)&&due(g)).length
    return count?[{period:q.period,month:m,count}]:[]
  })
  // What someone else changed this month in the KRs a person answers for, contributes to or is aligned with.
  const mine=page==='my'&&db.stage==='active'?[...shown.rows,...shown.personalRows].filter(g=>g.owner===actor||g.editors.includes(actor)):[]
  const recent=mine.length?changedSince(db,[...mine.map(g=>g.id),...mine.flatMap(g=>g.supports),
    ...shown.rows.filter(r=>mine.some(g=>g.alignedObjectiveId&&g.alignedObjectiveId===r.objectiveId)).map(r=>r.id)],actor,monthStart(db)):[]
  const adminLink='/admin?'+new URLSearchParams({tab:'organization',period,month:String(month)})
  const common={tr,source,recent,adminLink,leadsNow:unit=>leads(today,actor,unit),teamsNow:today,reload,power,mayFill,maySignOff,signOffMonth,missed,priorMissed,thisMonth,canStage,canStart,canCreate,reassignable,viewer:!!current().viewer,planning:drafting?planning:null,leavePlanner,setPlanning,latestMonth,showMonth,memberUnits,canPlan,period,periods,periodLabel,calendarMonth,monthLabel,switchQuarter,people,db,change,go,route:{page,team:unit},setMonth,actor,manager,team,tl,home,modal,open,openGoal,transfer,close:()=>setModal(modal?.back||null),notify,editable,reportable,phaseLabel,advance,
    drafts,setDrafts,submit,follow,priorIssues,chooseTeam,master,page,filter:filters[page]||baseFilter,setFilter,
    english,setEnglish,statsTeam,setStatsTeam,search,setSearch,tab,setTab,meeting,setMeeting,switchActor,temporary}
  common.calendar=current().calendar
  common.periodsData=catalog
  common.archiveIds=Object.keys(catalog).filter(id=>catalog[id].archive)
  common.periodControl=<QuarterControl ctx={{...view,...common}}/>
  const scope={db,actor,team,master,page,modal,english,tr,filter:filters[page]||baseFilter}
  const plan={...rowsOf(scope,view,month),...common}
  const listed=rowsOf(scope,shown,month,dueMonth)
  // Reports are written against the month they are for, as the server will check them, for the KRs the page lists.
  const filing=dueMonth<month?{...rowsOf(scope,asked,dueMonth),...common,scopeTitle:listed.scopeTitle,
    scopeRows:listed.scopeRows.map(g=>byId(asked.all,g.id)).filter(Boolean)}:plan
  const ctx={...listed,...common,editing,
    editRow:id=>setEditing(editing===id?'':id),
    progressRow:id=>editing===id&&!meeting&&(
    <div className="workflow" key={id+month}>
      <Monthly ctx={filing} quickId={id} inline onClose={()=>setEditing('')}/>
    </div>
  )}
  const modalContext=!modal?ctx:planChanges.includes(modal.kind)?plan:['quick','batch','drafts'].includes(modal.kind)?filing:ctx
  const active={master:'engineering',my:'myActions',team:'overview',stats:'teams',map:'okrMap',search:'search'}[page]
  const Page={master:Engineering,team:Team,my:MyActions,stats:Statistics,map:MapView,search:SearchPage}[page]
  return <Studio.Provider value={ctx}><Local.Provider value={ctx}>
    {shownQuarters.map(q=><Translations key={q.period} db={q} lang={lang}/>)}
    <div inert={switching} aria-busy={switching}>
    <div id="production-view">
      <AppShell active={active} teamScope={{team:team?.name,period}}>
        {db.archive?<Archive key={period+page} ctx={ctx}/>:drafting?<Planner ctx={{...plan,editing}} key={[period,actor,planning.unit,planning.personal,planning.reset].join(':')}/>:<Page ctx={ctx} key={period+page+actor} />}
      </AppShell>

    </div>
    <div className="workflow">
      {modal&&<Studio.Provider value={modalContext}><Overlay key={modal.kind+modal.id}/></Studio.Provider>}
      {toast&&<div role="status" className={'toast '+(toast.error?'bad':'')}>{toast.error?<TriangleAlert size={17}/>:<CheckCircle2 size={17}/>}{toast.text}<button onClick={()=>setToast(null)} aria-label={english?'Dismiss':'关闭提示'}><X size={15}/></button></div>}
    </div>
    </div>
  </Local.Provider></Studio.Provider>
}
export default function Page(){return <Bootstrap App={App}/>}
