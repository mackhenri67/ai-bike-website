"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import styles from "./AdminEventQA.module.css";

type Answer={id:string;questionId:string;authorName:string;authorRole:"customer"|"admin";body:string;createdAt:string};
type Question={id:string;eventId:string;authorName:string;body:string;createdAt:string;event:{title:string;slug:string;status:string}|null;answers:Answer[]};
const prettyDate=(v:string)=>new Date(v).toLocaleString("en-PH",{timeZone:"Asia/Manila",month:"short",day:"numeric",year:"numeric",hour:"numeric",minute:"2-digit"});
const initials=(v:string)=>v.trim().split(/\s+/).slice(0,2).map(part=>part.charAt(0).toUpperCase()).join("")||"C";

export default function AdminEventQA(){
 const [questions,setQuestions]=useState<Question[]>([]);
 const [drafts,setDrafts]=useState<Record<string,string>>({});
 const [loading,setLoading]=useState(true);
 const [busy,setBusy]=useState<string|null>(null);
 const [error,setError]=useState<string|null>(null);
 const [notice,setNotice]=useState<string|null>(null);
 const [eventFilter,setEventFilter]=useState("all");
 const [questionToDelete,setQuestionToDelete]=useState<Question|null>(null);
 const [questionDeleteError,setQuestionDeleteError]=useState<string|null>(null);
 const deleteQuestionDialog=useRef<HTMLDialogElement>(null);
 useEffect(()=>{
  const dialog=deleteQuestionDialog.current;
  if(!dialog)return;
  if(questionToDelete&&!dialog.open)dialog.showModal();
  else if(!questionToDelete&&dialog.open)dialog.close();
 },[questionToDelete]);

 const refresh=useCallback(async(signal?:AbortSignal)=>{
  const response=await fetch("/api/admin/event-qa",{cache:"no-store",credentials:"same-origin",signal});
  const result=await response.json();
  if(!response.ok)throw new Error(result.error||"Event questions could not be loaded.");
  setQuestions(Array.isArray(result.questions)?result.questions:[]);
  setError(null);setLoading(false);
 },[]);

 useEffect(()=>{
  let active=true,running=false;const controller=new AbortController();
  const load=async()=>{if(running||document.visibilityState==="hidden")return;running=true;try{await refresh(controller.signal);}catch(e){if(active&&!controller.signal.aborted){setError(e instanceof Error?e.message:"Event questions could not be loaded.");setLoading(false);}}finally{running=false;}};
  void load();const timer=window.setInterval(()=>void load(),15000);
  window.addEventListener("focus",load);document.addEventListener("visibilitychange",load);
  return()=>{active=false;controller.abort();window.clearInterval(timer);window.removeEventListener("focus",load);document.removeEventListener("visibilitychange",load);};
 },[refresh]);

 const reply=async(event:React.FormEvent<HTMLFormElement>,questionId:string)=>{
  event.preventDefault();if(busy)return;setBusy(questionId);setError(null);setNotice(null);
  try{
   const response=await fetch("/api/admin/event-qa",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({question_id:questionId,body:drafts[questionId]??""})});
   const result=await response.json();if(!response.ok)throw new Error(result.error||"Your answer could not be posted.");
   setDrafts(prev=>({...prev,[questionId]:""}));setNotice("Your reply has been posted.");await refresh();
  }catch(e){setError(e instanceof Error?e.message:"Your reply could not be posted.");}finally{setBusy(null);}
 };

 const remove=async(kind:"question"|"answer",id:string)=>{
  if(busy)return;
  if(kind==="answer"&&!window.confirm("Remove this answer? This cannot be undone."))return;
  if(kind==="question"&&questionToDelete?.id!==id)return;
  setBusy(id);setError(null);setQuestionDeleteError(null);setNotice(null);
  try{
   const response=await fetch("/api/admin/event-qa",{method:"DELETE",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({kind,id})});
   const result=await response.json();if(!response.ok)throw new Error(result.error||"The item could not be removed.");
   if(kind==="question")setQuestionToDelete(null);
   setNotice(kind==="question"?"Question and its answers removed.":"Answer removed.");await refresh();
  }catch(e){
   const message=e instanceof Error?e.message:"The item could not be removed.";
   if(kind==="question")setQuestionDeleteError(message);else setError(message);
  }finally{setBusy(null);}
 };

 const eventOptions=[...new Map(questions.filter(q=>q.event).map(q=>[q.eventId,{id:q.eventId,title:q.event!.title}])).values()];
 const visible=eventFilter==="all"?questions:questions.filter(q=>q.eventId===eventFilter);
 const unansweredCount=visible.filter(q=>q.answers.length===0).length;
 const answeredCount=visible.length-unansweredCount;

 return <section className={styles.panel} aria-label="Event questions and answers">
  <div className={styles.toolbar}>
   <div className={styles.toolbarCopy}><span className={styles.eyebrow}>PUBLIC DISCUSSIONS</span><h2>Event Questions &amp; Answers</h2><p>Respond as LNR Cycle Center and keep event discussions helpful and on-topic.</p></div>
   <label className={styles.filter}><span>Filter by event</span><select value={eventFilter} onChange={e=>setEventFilter(e.target.value)}><option value="all">All events</option>{eventOptions.map(item=><option key={item.id} value={item.id}>{item.title}</option>)}</select></label>
  </div>
  <div className={styles.summary}>
   <div className={styles.summaryItem}><span className={styles.summaryNumber}>{visible.length}</span><span>Total questions</span></div>
   <span className={styles.summaryDivider} aria-hidden="true"/>
   <div className={styles.summaryItem}><span className={styles.summaryNumber}>{unansweredCount}</span><span>Awaiting reply</span></div>
   <span className={styles.summaryDivider} aria-hidden="true"/>
   <div className={styles.summaryItem}><span className={styles.summaryNumber}>{answeredCount}</span><span>Answered</span></div>
  </div>
  {error?<p className={styles.error} role="alert">{error}<button type="button" onClick={()=>{setLoading(true);void refresh().catch(e=>setError(e instanceof Error?e.message:"Please try again."));}}>Retry</button></p>:null}
  {notice?<p className={styles.success} role="status">{notice}</p>:null}
  {loading?<p className={styles.empty}>Loading event questions…</p>:null}
  {!loading&&!visible.length?<div className={styles.emptyState}><span className={styles.emptyIcon} aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H7l-3.5 2v-5.2A7.5 7.5 0 1 1 20 11.5Z"/><path d="M8 11.5h8"/></svg></span><strong>No questions to show</strong><span>Customer questions for published events will appear here.</span></div>:null}
  <div className={styles.list}>
   {visible.map(q=><article key={q.id} className={styles.question}>
    <div className={styles.eventLine}><span className={styles.eventMarker} aria-hidden="true"/><strong>{q.event?.title??"Event"}</strong>{q.event?.slug?<Link href={"/events/"+q.event.slug+"#event-questions"} target="_blank" rel="noreferrer">Open event page ↗</Link>:null}<span className={q.answers.length?styles.answeredStatus:styles.pendingStatus}>{q.answers.length?"Answered":"Needs reply"}</span></div>
    <header className={styles.questionHeader}>
     <div className={styles.author}><span className={styles.avatar} aria-hidden="true">{initials(q.authorName)}</span><span className={styles.authorDetails}><strong>{q.authorName}</strong><time dateTime={q.createdAt}>{prettyDate(q.createdAt)}</time></span></div>
     <button type="button" className={styles.removeQuestion} disabled={busy!==null} onClick={()=>{setQuestionDeleteError(null);setQuestionToDelete(q);}}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 14h10l1-14M9 7V4h6v3"/></svg>Remove question</button>
    </header>
    <p className={styles.questionBody}>{q.body}</p>
    <div className={styles.replyHeading}><span>{q.answers.length?"Replies ("+q.answers.length+")":"No replies yet"}</span></div>
    {q.answers.length?
     <div className={styles.answers}>{q.answers.map(a=><div key={a.id} className={styles.answer+(a.authorRole==="admin"?" "+styles.adminAnswer:"")}>
      <div className={styles.answerHeader}>
       <div className={styles.author}><span className={styles.avatar+(a.authorRole==="admin"?" "+styles.adminAvatar:"")} aria-hidden="true">{a.authorRole==="admin"?"L":initials(a.authorName)}</span><span className={styles.authorDetails}><strong>{a.authorName}</strong><span className={a.authorRole==="admin"?styles.adminTag:styles.customerTag}>{a.authorRole==="admin"?"LNR Cycle Center":"Customer"}</span><time dateTime={a.createdAt}>{prettyDate(a.createdAt)}</time></span></div>
       <button type="button" className={styles.removeAnswer} title="Remove answer" aria-label={"Remove answer by "+a.authorName} disabled={busy!==null} onClick={()=>void remove("answer",a.id)}>×</button>
      </div>
      <p>{a.body}</p>
     </div>)}</div>
     :<p className={styles.noAnswers}>Be the first to provide an official answer.</p>}
    <form className={styles.replyForm} onSubmit={e=>void reply(e,q.id)}>
     <div className={styles.replyFormHeading}><span className={styles.adminAvatarSmall}>L</span><label htmlFor={"admin-event-answer-"+q.id}>Reply as LNR Cycle Center</label></div>
     <textarea id={"admin-event-answer-"+q.id} rows={2} maxLength={1200} minLength={2} required value={drafts[q.id]??""} onChange={e=>setDrafts(prev=>({...prev,[q.id]:e.target.value}))} placeholder="Write an official answer for this event question…"/>
     <div className={styles.replyFooter}><small>{(drafts[q.id]??"").length}/1200 characters</small><button type="submit" disabled={busy!==null||(drafts[q.id]??"").trim().length<2}>{busy===q.id?"Posting…":"Post reply"}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg></button></div>
    </form>
   </article>)}
  </div>
  <dialog ref={deleteQuestionDialog} className={styles.deleteQuestionDialog} aria-labelledby="delete-event-question-title" onCancel={event=>{if(busy)event.preventDefault();else{setQuestionToDelete(null);setQuestionDeleteError(null);}}}>
   <div className={styles.deleteQuestionIcon} aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 14h10l1-14M9 7V4h6v3"/></svg></div>
   <h3 id="delete-event-question-title">Delete this question?</h3>
   <p>This permanently deletes the customer question and every answer attached to it. This action cannot be undone.</p>
   {questionToDelete?<blockquote>{questionToDelete.body}</blockquote>:null}
   {questionDeleteError?<p className={styles.deleteQuestionError} role="alert">{questionDeleteError}</p>:null}
   <div className={styles.deleteQuestionActions}>
    <button type="button" disabled={Boolean(busy)} onClick={()=>{setQuestionToDelete(null);setQuestionDeleteError(null);}}>Keep question</button>
    <button type="button" className={styles.deleteQuestionConfirm} disabled={Boolean(busy)||!questionToDelete} onClick={()=>questionToDelete&&void remove("question",questionToDelete.id)}>{busy&&questionToDelete?"Deleting…":"Delete question"}</button>
   </div>
  </dialog>
  <p className={styles.footerNote}>Removing a question also permanently removes all answers attached to it.</p>
 </section>;
}
