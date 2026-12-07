"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import styles from "./EventQuestions.module.css";

type Answer={id:string;authorName:string;authorRole:"customer"|"admin";body:string;createdAt:string};
type Question={id:string;authorName:string;body:string;createdAt:string;answers:Answer[]};
const prettyDate=(value:string)=>new Date(value).toLocaleString("en-PH",{timeZone:"Asia/Manila",month:"short",day:"numeric",year:"numeric",hour:"numeric",minute:"2-digit"});

export default function EventQuestions({eventId,eventSlug,signedIn}:{eventId:string;eventSlug:string;signedIn:boolean}){
 const [questions,setQuestions]=useState<Question[]>([]);
 const [loaded,setLoaded]=useState(false);
 const [error,setError]=useState<string|null>(null);
 const [notice,setNotice]=useState<string|null>(null);
 const [draft,setDraft]=useState("");
 const [answerDrafts,setAnswerDrafts]=useState<Record<string,string>>({});
 const [replyingTo,setReplyingTo]=useState<string|null>(null);
 const [busy,setBusy]=useState(false);
 const endpoint="/api/events/"+eventId+"/questions";
 const loginUrl="/login?next="+encodeURIComponent("/events/"+eventSlug);
 const refresh=useCallback(async(signal?:AbortSignal)=>{
  const response=await fetch(endpoint,{cache:"no-store",credentials:"same-origin",signal});
  const result=await response.json();
  if(!response.ok)throw new Error(result.error||"Questions could not be loaded.");
  setQuestions(Array.isArray(result.questions)?result.questions:[]);
  setError(null);setLoaded(true);
 },[endpoint]);
 useEffect(()=>{
  let active=true,running=false;const controller=new AbortController();
  const load=async()=>{if(running||document.visibilityState==="hidden")return;running=true;try{await refresh(controller.signal);}catch(e){if(active&&!controller.signal.aborted){setError(e instanceof Error?e.message:"Questions could not be loaded.");setLoaded(true);}}finally{running=false;}};
  void load();const interval=window.setInterval(()=>void load(),20000);
  window.addEventListener("focus",load);document.addEventListener("visibilitychange",load);
  return()=>{active=false;controller.abort();window.clearInterval(interval);window.removeEventListener("focus",load);document.removeEventListener("visibilitychange",load);};
 },[refresh]);
 const post=async(url:string,body:string)=>{const response=await fetch(url,{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({body})});const result=await response.json();if(!response.ok)throw new Error(result.error||"Your post could not be saved.");};
 const ask=async(event:React.FormEvent<HTMLFormElement>)=>{event.preventDefault();if(busy)return;setBusy(true);setError(null);setNotice(null);try{await post(endpoint,draft);setDraft("");setNotice("Your question has been posted.");await refresh();}catch(e){setError(e instanceof Error?e.message:"Your question could not be posted.");}finally{setBusy(false);}};
 const answer=async(event:React.FormEvent<HTMLFormElement>,questionId:string)=>{event.preventDefault();if(busy)return;setBusy(true);setError(null);setNotice(null);try{await post(endpoint+"/"+questionId+"/answers",answerDrafts[questionId]??"");setAnswerDrafts(prev=>({...prev,[questionId]:""}));setReplyingTo(null);setNotice("Your answer has been posted.");await refresh();}catch(e){setError(e instanceof Error?e.message:"Your answer could not be posted.");}finally{setBusy(false);}};
 return <section id="event-questions" className={styles.section} aria-labelledby="event-questions-title">
  <div className={styles.heading}><div><h2 id="event-questions-title">Event Questions &amp; Answers</h2><p>Ask about this event or help another rider with an answer.</p></div><span className={styles.count}>{questions.length} {questions.length===1?"question":"questions"}</span></div>
  {error?<p className={styles.error} role="alert">{error} <button type="button" onClick={()=>void refresh().catch(e=>setError(e instanceof Error?e.message:"Please try again."))}>Try again</button></p>:null}
  {notice?<p className={styles.success} role="status">{notice}</p>:null}
  {signedIn?<form className={styles.askForm} onSubmit={ask}><label htmlFor={"event-question-"+eventId}>Ask a question</label><textarea id={"event-question-"+eventId} value={draft} onChange={e=>setDraft(e.target.value)} minLength={5} maxLength={1200} rows={3} placeholder="Ask about the route, schedule, registration, requirements, or other event details…" required/><div className={styles.formFooter}><small>{draft.length}/1200 characters</small><button type="submit" disabled={busy||draft.trim().length<5}>{busy?"Posting…":"Post question"}</button></div></form>:<p className={styles.signInNote}><Link href={loginUrl}>Sign in</Link> to ask a question or answer another customer.</p>}
  <div className={styles.questionList}>
   {!loaded?<p className={styles.empty}>Loading event questions…</p>:null}
   {loaded&&!questions.length?<p className={styles.empty}>No questions yet. Be the first to ask about this event.</p>:null}
   {questions.map(question=><article key={question.id} className={styles.question}>
    <div className={styles.questionMeta}><strong>{question.authorName}</strong><time dateTime={question.createdAt}>{prettyDate(question.createdAt)}</time></div>
    <p className={styles.questionBody}>{question.body}</p>
    {question.answers.length?<div className={styles.answers}>{question.answers.map(item=><div key={item.id} className={styles.answer}><div className={styles.answerMeta}><strong>{item.authorName}</strong>{item.authorRole==="admin"?<span className={styles.shopBadge}>LNR Cycle Center</span>:null}<time dateTime={item.createdAt}>{prettyDate(item.createdAt)}</time></div><p>{item.body}</p></div>)}</div>:null}
    {signedIn?(replyingTo===question.id?<form className={styles.answerForm} onSubmit={e=>void answer(e,question.id)}><label htmlFor={"event-answer-"+question.id}>Write an answer</label><textarea id={"event-answer-"+question.id} rows={2} minLength={2} maxLength={1200} required value={answerDrafts[question.id]??""} onChange={e=>setAnswerDrafts(prev=>({...prev,[question.id]:e.target.value}))} placeholder="Share helpful information with other riders…"/><div className={styles.formFooter}><button type="button" className={styles.cancel} onClick={()=>setReplyingTo(null)} disabled={busy}>Cancel</button><button type="submit" disabled={busy||(answerDrafts[question.id]??"").trim().length<2}>{busy?"Posting…":"Post answer"}</button></div></form>:<button type="button" className={styles.replyButton} onClick={()=>setReplyingTo(question.id)}>Answer question</button>):null}
   </article>)}
  </div>
  <p className={styles.guideline}>Keep questions and answers relevant to the event and respectful to other participants.</p>
 </section>;
}
