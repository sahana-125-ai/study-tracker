// Study Tracker - FIXED SEARCH + SESSION TIME TRACKING
let boards={},exams={},currentBoardId=null,currentExamId=null,currentEditingResource=null,currentEditingExam=null,selectedFile=null,searchActive=false,youtubePlayer=null,currentVideoResource=null,trackingInterval=null;

// NEW: Session time tracking
let sessionStartTime=Date.now();
let sessionTimeInterval=null;

window.onload=()=>{
    loadBoards();
    loadExams();
    loadAnalytics();
    startSessionTracking();  // NEW
};

function onYouTubeIframeAPIReady(){console.log('YT API ready')}

// NEW: Start tracking session time
function startSessionTracking(){
    // Update every 30 seconds
    sessionTimeInterval=setInterval(()=>{
        updateSessionTime();
    },30000);

    // Also update on page unload
    window.addEventListener('beforeunload',()=>{
        updateSessionTime();
    });
}

// NEW: Send session time to server
async function updateSessionTime(){
    const elapsed=Math.floor((Date.now()-sessionStartTime)/1000);
    if(elapsed<10)return; // Skip if less than 10 seconds

    try{
        await fetch('/api/session/time',{
            method:'POST',
            headers:{'Content-Type':'application/json'},
            body:JSON.stringify({seconds:elapsed})
        });
        sessionStartTime=Date.now(); // Reset counter
    }catch(err){
        console.error('Error updating session time:',err);
    }
}

// Format seconds to HH:MM:SS
function formatSessionTime(totalSeconds){
    const hours=Math.floor(totalSeconds/3600);
    const minutes=Math.floor((totalSeconds%3600)/60);
    const seconds=totalSeconds%60;
    if(hours>0){
        return `${hours}h ${minutes}m`;
    }else if(minutes>0){
        return `${minutes}m ${seconds}s`;
    }else{
        return `${seconds}s`;
    }
}

async function loadBoards(){
    try{
        const res=await fetch('/api/boards');
        if(!res.ok){
            console.error('Load boards failed:',res.status);
            return;
        }
        boards=await res.json();
        displayBoards();
        loadAnalytics();
    }catch(err){
        console.error('Error loading boards:',err);
    }
}

async function loadExams(){
    try{
        const res=await fetch('/api/exams');
        exams=await res.json();
        displayExams();
    }catch(err){
        console.error('Error loading exams:',err);
    }
}

async function loadAnalytics(){
    try{
        const res=await fetch('/api/analytics');
        const data=await res.json();
        updateDashboardStats(data);
        updateAnalyticsTab(data);
    }catch(err){
        console.error('Error loading analytics:',err);
    }
}

// FIXED SEARCH FUNCTION - Simplified and guaranteed to work
async function search(){
    const inputElem=document.getElementById('searchInput');
    if(!inputElem){
        console.error('[SEARCH] Search input not found!');
        return;
    }

    const query=inputElem.value.trim();
    console.log(`[SEARCH] Starting search for: "${query}"`);

    try{
        const response=await fetch('/api/boards/search',{
            method:'POST',
            headers:{'Content-Type':'application/json'},
            body:JSON.stringify({query:query})
        });

        if(!response.ok){
            console.error(`[SEARCH] Server error: ${response.status}`);
            alert('Search failed. Check console for details.');
            return;
        }

        const results=await response.json();
        console.log(`[SEARCH] Received ${Object.keys(results).length} results`);

        boards=results;
        displayBoards();
        searchActive=true;

        // Show result count
        const count=Object.keys(results).length;
        console.log(`[SEARCH] ✓ Found ${count} board(s) for "${query}"`);

    }catch(err){
        console.error('[SEARCH] Error:',err);
        alert('Search error: '+err.message);
    }
}

function clearSearch(){
    const inputElem=document.getElementById('searchInput');
    if(inputElem){
        inputElem.value='';
    }

    if(searchActive){
        console.log('[SEARCH] Clearing search - reloading all boards');
        loadBoards();
        searchActive=false;
    }
}

// Allow Enter key to trigger search
document.addEventListener('DOMContentLoaded',()=>{
    const searchInput=document.getElementById('searchInput');
    if(searchInput){
        searchInput.addEventListener('keypress',(e)=>{
            if(e.key==='Enter'){
                search();
            }
        });
    }
});

function updateDashboardStats(data){
    document.getElementById('totalBoards').textContent=data.total_boards;
    document.getElementById('totalPDFs').textContent=data.total_pdfs;
    document.getElementById('totalVideos').textContent=data.total_videos||0;
    document.getElementById('totalLinks').textContent=data.total_links||0;
    document.getElementById('completedCount').textContent=data.completed;
    const progress=data.overall_progress;
    const circumference=2*Math.PI*45;
    const offset=circumference-(progress/100)*circumference;
    document.getElementById('overallProgressCircle').style.strokeDashoffset=offset;
    document.getElementById('overallProgressText').textContent=progress+'%';
}

function updateAnalyticsTab(data){
    const total=data.total_resources||1;
    document.getElementById('completedBar').style.width=(data.completed/total*100).toFixed(1)+'%';
    document.getElementById('completedPercent').textContent=(data.completed/total*100).toFixed(1)+'%';
    document.getElementById('progressBar').style.width=(data.in_progress/total*100).toFixed(1)+'%';
    document.getElementById('progressPercent').textContent=(data.in_progress/total*100).toFixed(1)+'%';
    document.getElementById('notStartedBar').style.width=(data.not_started/total*100).toFixed(1)+'%';
    document.getElementById('notStartedPercent').textContent=(data.not_started/total*100).toFixed(1)+'%';
    document.getElementById('avgPDFProgress').textContent=data.avg_pdf_progress+'%';
    document.getElementById('avgVideoProgress').textContent=(data.avg_video_progress||0)+'%';

    // NEW: Display session time
    if(data.session_time!==undefined){
        document.getElementById('sessionTime').textContent=formatSessionTime(data.session_time);
    }
}

function displayBoards(){
    const grid=document.getElementById('boardsGrid');
    if(!grid)return;

    grid.innerHTML='';
    const keys=Object.keys(boards);

    if(keys.length===0){
        const msg=searchActive?'No boards found matching your search':'No boards yet. Create one!';
        grid.innerHTML=`<div class="empty">${msg}</div>`;
        return;
    }

    keys.forEach(id=>{
        const board=boards[id];
        const resources=board.resources||[];
        const completed=resources.filter(r=>r.status==='Completed').length;
        const total=resources.length;
        const progress=total>0?Math.round((completed/total)*100):0;
        const card=document.createElement('div');
        card.className='board-card';
        card.innerHTML=`<div class="board-header"><h3>${esc(board.name)}</h3><button class="btn-del" onclick="deleteBoard('${id}',event)">×</button></div>${board.description?`<p class="board-desc">${esc(board.description)}</p>`:''}<div class="board-progress"><div class="progress-bar-sm"><div class="progress-fill-sm" style="width:${progress}%"></div></div><span class="progress-label">${progress}% Complete</span></div><div class="board-meta"><span>📁 ${total}</span><span>✅ ${completed}</span></div><button class="btn btn-view" onclick="viewBoard('${id}')">View</button>`;
        grid.appendChild(card);
    });
}

function displayExams(){
    const grid=document.getElementById('examsGrid');
    grid.innerHTML='';
    const keys=Object.keys(exams);
    if(keys.length===0){grid.innerHTML='<div class="empty">No exams yet</div>';return}
    keys.forEach(id=>{
        const exam=exams[id];
        const questionCount=exam.questions?exam.questions.length:0;
        const card=document.createElement('div');
        card.className='exam-card';
        card.innerHTML=`<div class="exam-header"><h3>🎯 ${esc(exam.name)}</h3><button class="btn-del" onclick="deleteExam('${id}',event)">×</button></div><div class="exam-date">📅 ${exam.date}</div><div class="exam-questions-count">📝 ${questionCount} questions</div><div class="exam-progress"><label>${exam.progress}%</label><div class="progress-bar-md"><div class="progress-fill-md" style="width:${exam.progress}%"></div></div></div><div class="exam-actions"><button class="btn btn-sm btn-primary" onclick="viewExamQuestions('${id}')">Questions</button><button class="btn btn-sm" onclick="showUpdateExamModal('${id}')">Progress</button></div>`;
        grid.appendChild(card);
    });
}

// Exam Questions Functions
function viewExamQuestions(examId){currentExamId=examId;document.getElementById('examQuestionsTitle').textContent=exams[examId].name+' - Questions';loadExamQuestions(examId);document.getElementById('viewExamQuestionsModal').classList.add('show')}
function hideExamQuestionsModal(){document.getElementById('viewExamQuestionsModal').classList.remove('show');currentExamId=null}
async function loadExamQuestions(examId){try{const res=await fetch(`/api/exams/${examId}/questions`);const questions=await res.json();displayQuestions(questions)}catch(err){console.error(err)}}
function displayQuestions(questions){const grid=document.getElementById('questionsGrid');grid.innerHTML='';if(questions.length===0){grid.innerHTML='<div class="empty">No questions yet. Click + Add Question</div>';return}questions.forEach(q=>{const card=document.createElement('div');card.className='flip-card';card.innerHTML=`<div class="flip-card-inner"><div class="flip-card-front"><div class="flip-card-label">QUESTION</div><p class="flip-card-text">${esc(q.question)}</p><div class="flip-hint">Click to flip →</div></div><div class="flip-card-back"><div class="flip-card-label">ANSWER</div><p class="flip-card-text">${esc(q.answer)}</p><button class="btn btn-xs btn-del" onclick="deleteQuestion('${q.id}',event)">Delete</button></div></div>`;card.querySelector('.flip-card-inner').onclick=(e)=>{if(!e.target.classList.contains('btn-del')){card.classList.toggle('flipped')}};grid.appendChild(card)})}
function showAddQuestionModal(){document.getElementById('addQuestionModal').classList.add('show')}
function hideAddQuestionModal(){document.getElementById('addQuestionModal').classList.remove('show');document.getElementById('questionText').value='';document.getElementById('answerText').value=''}
async function addQuestion(){const question=document.getElementById('questionText').value.trim();const answer=document.getElementById('answerText').value.trim();if(!question||!answer){alert('Please enter both question and answer');return}try{await fetch(`/api/exams/${currentExamId}/questions`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({question,answer})});hideAddQuestionModal();await loadExams();await loadExamQuestions(currentExamId)}catch(err){console.error(err)}}
async function deleteQuestion(questionId,event){event.stopPropagation();if(!confirm('Delete this question?'))return;try{await fetch(`/api/exams/${currentExamId}/questions/${questionId}`,{method:'DELETE'});await loadExams();await loadExamQuestions(currentExamId)}catch(err){console.error(err)}}

// Board Functions
function showTab(event,tabName){document.querySelectorAll('.tab').forEach(t=>t.classList.remove('active'));document.querySelectorAll('.tab-content').forEach(t=>t.classList.add('hidden'));event.target.classList.add('active');document.getElementById(tabName+'Tab').classList.remove('hidden');if(tabName==='analytics')loadAnalytics()}
function showCreateBoardModal(){document.getElementById('createBoardModal').classList.add('show')}
function hideCreateBoardModal(){document.getElementById('createBoardModal').classList.remove('show')}
async function createBoard(){const name=document.getElementById('boardName').value.trim();if(!name)return;try{await fetch('/api/boards',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name,description:document.getElementById('boardDesc').value.trim()})});hideCreateBoardModal();document.getElementById('boardName').value='';document.getElementById('boardDesc').value='';await loadBoards()}catch(err){console.error(err)}}
async function deleteBoard(id,event){event.stopPropagation();if(!confirm('Delete this board?'))return;await fetch(`/api/boards/${id}`,{method:'DELETE'});await loadBoards()}
function viewBoard(id){currentBoardId=id;document.getElementById('boardTitle').textContent=boards[id].name;displayResources(boards[id].resources||[]);document.getElementById('viewBoardModal').classList.add('show')}
function hideViewBoardModal(){document.getElementById('viewBoardModal').classList.remove('show')}
function formatTime(seconds){const mins=Math.floor(seconds/60);const secs=Math.floor(seconds%60);return `${mins}:${secs.toString().padStart(2,'0')}`}

function displayResources(resources){const list=document.getElementById('resourcesList');list.innerHTML='';if(resources.length===0){list.innerHTML='<div class="empty">No resources yet</div>';return}resources.forEach(r=>{const item=document.createElement('div');item.className='resource-item';const thumbnailHTML=r.thumbnail?`<div class="resource-thumbnail"><img src="${r.thumbnail}" onerror="this.style.display='none'"></div>`:'';if(r.type==='pdf'){item.innerHTML=`${thumbnailHTML}<div class="resource-content"><div class="resource-header"><h4>📄 ${esc(r.title)}</h4><button class="btn-del" onclick="deleteResource('${r.id}')">×</button></div>${r.filename?`<a href="/uploads/${r.filename}" target="_blank">View PDF</a>`:''}<div><span>${r.current_page||0}/${r.total_pages||0} pages (${r.progress||0}%)</span><div class="progress-bar-md"><div class="progress-fill-md" style="width:${r.progress||0}%"></div></div><span class="status status-${r.status.toLowerCase().replace(' ','-')}">${r.status}</span>${r.total_pages>0?`<button class="btn btn-xs" onclick="showProgressModal('${r.id}')">Update</button>`:''}</div></div>`}else if(r.type==='video'){const watched=r.progress||0;const remaining=100-watched;const watchedTime=r.watch_time||0;const totalTime=r.duration||0;const remainingTime=totalTime-watchedTime;item.innerHTML=`${thumbnailHTML}<div class="resource-content"><div class="resource-header"><h4>📹 ${esc(r.title)}</h4><button class="btn-del" onclick="deleteResource('${r.id}')">×</button></div><a href="${esc(r.url)}" target="_blank" onclick="trackLinkClick('${r.id}',event)">${esc(r.url)}</a><div><div class="watch-ratio-small"><span class="watched-small">✅ ${watched}% (${formatTime(watchedTime)})</span><span class="remaining-small">⏳ ${remaining}% (${formatTime(remainingTime)})</span></div><div class="progress-bar-md"><div class="progress-fill-md" style="width:${watched}%"></div></div><span class="status status-${r.status.toLowerCase().replace(' ','-')}">${r.status}</span>${r.is_youtube?`<button class="btn btn-xs btn-success" onclick="playYouTubeVideo('${r.id}')">▶ Watch</button>`:''}</div></div>`}else{const clicks=r.clicks||0;const progress=r.progress||0;item.innerHTML=`${thumbnailHTML}<div class="resource-content"><div class="resource-header"><h4>🔗 ${esc(r.title)}</h4><button class="btn-del" onclick="deleteResource('${r.id}')">×</button></div><a href="${esc(r.url)}" target="_blank" onclick="trackLinkClick('${r.id}',event)">${esc(r.url)}</a><div><div class="click-tracker"><span>👆 ${clicks} visits</span><span>${progress}%</span></div><div class="progress-bar-md"><div class="progress-fill-md" style="width:${progress}%"></div></div><span class="status status-${r.status.toLowerCase().replace(' ','-')}">${r.status}</span></div></div>`}list.appendChild(item)})}

async function trackLinkClick(resourceId,event){try{await fetch(`/api/boards/${currentBoardId}/resources/${resourceId}/track-click`,{method:'POST'});await loadBoards();viewBoard(currentBoardId)}catch(err){console.error(err)}}
function playYouTubeVideo(resourceId){const board=boards[currentBoardId];const resource=board.resources.find(r=>r.id===resourceId);if(!resource||!resource.youtube_id)return;currentVideoResource=resource;document.getElementById('videoTitle').textContent=resource.title;document.getElementById('videoPlayerModal').classList.add('show');youtubePlayer=new YT.Player('videoPlayerContainer',{height:'480',width:'854',videoId:resource.youtube_id,events:{'onReady':onPlayerReady,'onStateChange':onPlayerStateChange}})}
function onPlayerReady(event){updateWatchRatio()}
function onPlayerStateChange(event){if(event.data==YT.PlayerState.PLAYING){startTracking()}else if(event.data==YT.PlayerState.PAUSED||event.data==YT.PlayerState.ENDED){stopTracking();if(event.data==YT.PlayerState.ENDED)updateVideoProgress()}}
function startTracking(){if(trackingInterval)clearInterval(trackingInterval);trackingInterval=setInterval(updateVideoProgress,5000)}
function stopTracking(){if(trackingInterval){clearInterval(trackingInterval);trackingInterval=null}}
function updateWatchRatio(){if(!youtubePlayer)return;const currentTime=youtubePlayer.getCurrentTime()||0;const duration=youtubePlayer.getDuration()||0;if(duration>0){const watchedPct=Math.round((currentTime/duration)*100);const remainingPct=100-watchedPct;const remainingTime=duration-currentTime;document.getElementById('watchedRatio').textContent=watchedPct+'%';document.getElementById('watchedTime').textContent=formatTime(currentTime);document.getElementById('remainingRatio').textContent=remainingPct+'%';document.getElementById('remainingTime').textContent=formatTime(remainingTime)}}
async function updateVideoProgress(){if(!youtubePlayer||!currentVideoResource)return;const currentTime=youtubePlayer.getCurrentTime();const duration=youtubePlayer.getDuration();updateWatchRatio();if(duration>0){try{const res=await fetch(`/api/boards/${currentBoardId}/resources/${currentVideoResource.id}/video-progress`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({watch_time:currentTime,duration:duration})});const data=await res.json();if(data.success){await loadBoards();viewBoard(currentBoardId)}}catch(err){console.error(err)}}}
function closeVideoPlayer(){stopTracking();if(youtubePlayer){youtubePlayer.destroy();youtubePlayer=null}document.getElementById('videoPlayerModal').classList.remove('show');document.getElementById('videoPlayerContainer').innerHTML='';currentVideoResource=null}
function showAddLinkModal(){document.getElementById('addLinkModal').classList.add('show')}
function hideAddLinkModal(){document.getElementById('addLinkModal').classList.remove('show')}
async function addLink(){const title=document.getElementById('linkTitle').value.trim();const url=document.getElementById('linkUrl').value.trim();if(!title||!url)return;try{await fetch(`/api/boards/${currentBoardId}/resources`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({title,url,type:document.getElementById('linkType').value})});hideAddLinkModal();document.getElementById('linkTitle').value='';document.getElementById('linkUrl').value='';await loadBoards();viewBoard(currentBoardId)}catch(err){console.error(err)}}
function showUploadPDFModal(){document.getElementById('uploadPDFModal').classList.add('show')}
function hideUploadPDFModal(){document.getElementById('uploadPDFModal').classList.remove('show')}
function handleFileSelect(event){selectedFile=event.target.files[0];if(selectedFile)document.getElementById('fileName').textContent=selectedFile.name}
async function uploadPDF(){const title=document.getElementById('pdfTitle').value.trim();if(!title||!selectedFile)return;document.getElementById('uploadBtn').disabled=true;try{const formData=new FormData();formData.append('pdf',selectedFile);const uploadRes=await fetch('/api/upload-pdf',{method:'POST',body:formData});const uploadData=await uploadRes.json();if(!uploadData.success)throw new Error('Upload failed');await fetch(`/api/boards/${currentBoardId}/resources`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({title,type:'pdf',filename:uploadData.filename,total_pages:parseInt(document.getElementById('pdfPages').value)||0,notes:document.getElementById('pdfNotes').value.trim()})});hideUploadPDFModal();document.getElementById('pdfTitle').value='';document.getElementById('pdfFile').value='';document.getElementById('pdfPages').value='';document.getElementById('pdfNotes').value='';document.getElementById('fileName').textContent='';selectedFile=null;await loadBoards();viewBoard(currentBoardId)}catch(err){console.error(err)}finally{document.getElementById('uploadBtn').disabled=false}}
function showProgressModal(resourceId){const board=boards[currentBoardId];const resource=board.resources.find(r=>r.id===resourceId);if(!resource)return;currentEditingResource=resource;document.getElementById('progressTitle').textContent=resource.title;document.getElementById('currentPage').value=resource.current_page||0;document.getElementById('totalPagesInfo').textContent=`Total: ${resource.total_pages}`;updateProgressPreview();document.getElementById('progressModal').classList.add('show')}
function hideProgressModal(){document.getElementById('progressModal').classList.remove('show')}
function updateProgressPreview(){if(!currentEditingResource)return;const current=parseInt(document.getElementById('currentPage').value)||0;const total=currentEditingResource.total_pages||0;const progress=total>0?Math.min(100,Math.round((current/total)*100)):0;document.getElementById('progressFill').style.width=progress+'%';document.getElementById('progressPercent').textContent=progress+'%'}
async function saveProgress(){const currentPage=parseInt(document.getElementById('currentPage').value)||0;try{await fetch(`/api/boards/${currentBoardId}/resources/${currentEditingResource.id}`,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({current_page:currentPage})});hideProgressModal();await loadBoards();viewBoard(currentBoardId)}catch(err){console.error(err)}}
async function deleteResource(resourceId){if(!confirm('Delete this resource?'))return;await fetch(`/api/boards/${currentBoardId}/resources/${resourceId}`,{method:'DELETE'});await loadBoards();viewBoard(currentBoardId)}
function showCreateExamModal(){document.getElementById('createExamModal').classList.add('show')}
function hideCreateExamModal(){document.getElementById('createExamModal').classList.remove('show')}
async function createExam(){const name=document.getElementById('examName').value.trim();const date=document.getElementById('examDate').value;if(!name||!date)return;try{await fetch('/api/exams',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name,date,subjects:document.getElementById('examSubjects').value.split(',').map(s=>s.trim())})});hideCreateExamModal();document.getElementById('examName').value='';document.getElementById('examDate').value='';document.getElementById('examSubjects').value='';await loadExams()}catch(err){console.error(err)}}
function showUpdateExamModal(examId){currentEditingExam=examId;const exam=exams[examId];document.getElementById('examTitle').textContent=exam.name;document.getElementById('examProgress').value=exam.progress;updateExamProgressPreview();document.getElementById('updateExamModal').classList.add('show')}
function hideUpdateExamModal(){document.getElementById('updateExamModal').classList.remove('show')}
function updateExamProgressPreview(){document.getElementById('examProgressPercent').textContent=document.getElementById('examProgress').value+'%'}
async function saveExamProgress(){try{await fetch(`/api/exams/${currentEditingExam}`,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({progress:parseInt(document.getElementById('examProgress').value)})});hideUpdateExamModal();await loadExams()}catch(err){console.error(err)}}
async function deleteExam(id,event){event.stopPropagation();if(!confirm('Delete this exam and all questions?'))return;await fetch(`/api/exams/${id}`,{method:'DELETE'});await loadExams()}
async function logout(){await fetch('/api/logout',{method:'POST'});window.location.href='/login'}
function esc(text){const div=document.createElement('div');div.textContent=text;return div.innerHTML}
window.onclick=(e)=>{if(e.target.classList.contains('modal'))e.target.classList.remove('show')};