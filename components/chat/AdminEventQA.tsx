"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import styles from "./AdminEventQA.module.css";
type Answer={id:string;questionId:string;authorName:string;authorRole:"customer"|"admin";body:string;createdAt:string};
type Question={id:string;eventId:string;authorName:string;body:string;createdAt:string;event:{title:string;slug:string;status:string}|null;answers:Answer[]};
const prettyDate=(v:string)=>new Date(v).toLocaleString("en-PH",{timeZone:"Asia/Manila",month:"short",day:"numeric",year:"numeric",hour:"numeric",minute:"2-digit"});
export default function AdminEventQA(){
 const [questions,setQuestions]=useState<Question[]>([]);
 const [drafts,setDrafts]=useState<Record<string,string>>({});
 const [loading,setLoading]=useState(true);
 const [busy,setBusy]=useState<string|null>(null);
 const [error,setError]=useState<string|null>(null);
 const [notice,setNotice]=useState<string|null>(null);
 const [eventFilter,setEventFilter]=useState("all");
 const refresh=useCallback(async(signal?:AbortSignal)=>{const response=await fetch("/api/admin/event-qa",{cache:"no-store",credentials:"same-origin",signal});const result=await response.json();if(!response.ok)throw new Error(result.error||"Event questions could not be loaded.");setQuestions(Array.isArray(result.questions)?result.questions:[]);setError(null);setLoading(false);},[]);
 useEffect(()=>{let active=true,running=false;const controller=new AbortController();const load=async()=>{if(running||document.visibilityState==="hidden")return;running=true;try{await refresh(controller.signal);}catch(e){if(active&&!controller.signal.aborted){setError(e instanceof Error?e.message:"Event questions could not be loaded.");setLoading(false);}}finally{running=false;}};void load();const timer=window.setInterval(()=>void load(),15000);window.addEventListener("focus",load);document.addEventListener("visibilitychange",load);return()=>{active=false;controller.abort();window.clearInterval(timer);window.removeEventListener("focus",load);document.removeEventListener("visibilitychange",load);};},[refresh]);
 const reply=async(event:React.FormEvent<HTMLFormElement>,questionId:string)=>{event.preventDefault();if(busy)return;setBusy(questionId);setError(null);setNotice(null);try{const response=await fetch("/api/admin/event-qa",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({question_id:questionId,body:drafts[questionId]??""})});const result=await response.json();if(!response.ok)throw new Error(result.error||"Your answer could not be posted.");setDrafts(prev=>({...prev,[questionId]:""}));setNotice("Your reply has been posted.");await refresh();}catch(e){setError(e instanceof Error?e.message:"Your reply could not be posted.");}finally{setBusy(null);}};
 const remove=async(kind:"question"|"answer",id:string)=>{if(busy||!window.confirm(kind==="question"?"Delete this question and all of its answers? This cannot be undone.":"Delete this answer? This cannot be undone."))return;setBusy(id);setError(null);setNotice(null);try{const response=await fetch("/api/admin/event-qa",{method:"DELETE",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({kind,id})});const result=await response.json();if(!response.ok)throw new Error(result.error||"The item could not be removed.");setNotice(kind==="question"?"Question and its answers removed.":"Answer removed.");await refresh();}catch(e){setError(e instanceof Error?e.message:"The item could not be removed.");}finally{setBusy(null);}};
 const eventOptions=[...new Map(questions.filter(q=>q.event).map(q=>[q.eventId,{id:q.eventId,title:q.event!.title}])).values()];
 const visible=eventFilter==="all"?questions:questions.filter(q=>q.eventId===eventFilter);
 return <section className={styles.panel} aria-label="Event questions and answers">
  <div className={styles.toolbar}><div><h2>Public event discussions</h2><p>Answer questions and moderate public replies posted on event pages.</p></div><label className={styles.filter}>Event<select value={eventFilter} onChange={e=>setEventFilter(e.target.value)}><option value="all">All events</option>{eventOptions.map(item=><option key={item.id} value={item.id}>{item.title}</option>)}</select></label></div>
  {error?<p className={styles.error} role="alert">{error} <button type="button" onClick={()=>{setLoading(true);void refresh().catch(e=>setError(e instanceof Error?e.message:"Please try again."));}}>Retry</button></p>:null}
  {notice?<p className={styles.success} role="status">{notice}</p>:null}
  {loading?<p className={styles.empty}>Loading event questions…</p>:null}
  {!loading&&!visible.length?<div className={styles.emptyState}><strong>No event questions yet</strong><span>Questions posted on published event pages will appear here.</span></div>:null}
  <div className={styles.list}>{visible.map(q=><article key={q.id} className={styles.question}>
   <div className={styles.eventLine}><span className={styles.eventTag}>{q.event?.title??"Event"}</span>{q.event?.slug?<Link href={"/events/"+q.event.slug} target="_blank" rel="noreferrer">View event ↗</Link>:null}</div>
   <header className={styles.questionHeader}><div><strong>{q.authorName}</strong><time dateTime={q.createdAt}>{prettyDate(q.createdAt)}</time></div><button type="button" className={styles.deleteButton} disabled={busy!==null} onClick={()=>void remove("question",q.id)}>Remove question</button></header>
   <p className={styles.questionBody}>{q.body}</p>
   {q.answers.length?<div className={styles.answers}>{q.answers.map(a=><div key={a.id} className={styles.answer}><div className={styles.answerHeader}><div><strong>{a.authorName}</strong><span className={a.authorRole==="admin"?styles.adminTag:styles.customerTag}>{a.authorRole==="admin"?"Admin":"Customer"}</span><time dateTime={a.createdAt}>{prettyDate(a.createdAt)}</time></div><button type="button" className={styles.removeAnswer} title="Remove answer" aria-label={"Remove answer by "+a.authorName} disabled={busy!==null} onClick={()=>void remove("answer",a.id)}>×</button></div><p>{a.body}</p></div>)}</div>:<p className={styles.noAnswers}>No answers yet.</p>}
   <form className={styles.replyForm} onSubmit={e=>void reply(e,q.id)}><label htmlFor={"admin-event-answer-"+q.id}>Reply as LNR Cycle Center</label><textarea id={"admin-event-answer-"+q.id} rows={2} maxLength={1200} minLength={2} required value={drafts[q.id]??""} onChange={e=>setDrafts(prev=>({...prev,[q.id]:e.target.value}))} placeholder="Write an official answer for this event question…"/><div className={styles.replyFooter}><small>{(drafts[q.id]??"").length}/1200</small><button type="submit" disabled={busy!==null||(drafts[q.id]??"").trim().length<2}>{busy===q.id?"Posting…":"Post reply"}</button></div></form>
  </article>)}</div>
  <p className={styles.footerNote}>Removing a question also permanently removes all answers attached to it.</p>
 </section>;
}
