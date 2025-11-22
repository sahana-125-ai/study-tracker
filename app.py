from flask import Flask, render_template, request, jsonify, session, redirect, url_for, send_from_directory
from werkzeug.utils import secure_filename
from functools import wraps
import json, os, hashlib, uuid, re, urllib.parse
from datetime import datetime, timedelta

app = Flask(__name__)
app.secret_key = 'final-fixed-tracker-2025'
app.config['UPLOAD_FOLDER'] = 'uploads'
app.config['MAX_CONTENT_LENGTH'] = 16 * 1024 * 1024

USERS_FILE = 'users.json'
BOARDS_FILE = 'boards.json'
EXAMS_FILE = 'exams.json'
SESSIONS_FILE = 'sessions.json'
ALLOWED_EXTENSIONS = {'pdf'}

def allowed_file(filename):
    return '.' in filename and filename.rsplit('.', 1)[1].lower() in ALLOWED_EXTENSIONS

def init_files():
    for f in [USERS_FILE, BOARDS_FILE, EXAMS_FILE, SESSIONS_FILE]:
        if not os.path.exists(f):
            with open(f, 'w') as file:
                json.dump({}, file)
    if not os.path.exists(app.config['UPLOAD_FOLDER']):
        os.makedirs(app.config['UPLOAD_FOLDER'])

def load_data(filename):
    try:
        with open(filename, 'r') as f:
            return json.load(f)
    except:
        return {}

def save_data(filename, data):
    with open(filename, 'w') as f:
        json.dump(data, f, indent=2)

def hash_pwd(pwd):
    return hashlib.sha256(pwd.encode()).hexdigest()

def login_required(f):
    @wraps(f)
    def wrapper(*args, **kwargs):
        if 'user_id' not in session:
            return redirect(url_for('login'))
        return f(*args, **kwargs)
    return wrapper

def extract_youtube_id(url):
    patterns = [
        r'(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/embed\/)([a-zA-Z0-9_-]{11})',
        r'youtube\.com\/watch\?.*v=([a-zA-Z0-9_-]{11})'
    ]
    for pattern in patterns:
        match = re.search(pattern, url)
        if match:
            return match.group(1)
    return None

def get_thumbnail_url(url, resource_type):
    youtube_id = extract_youtube_id(url)
    if youtube_id:
        return f"https://img.youtube.com/vi/{youtube_id}/mqdefault.jpg"
    try:
        parsed = urllib.parse.urlparse(url)
        domain = parsed.netloc
        return f"https://www.google.com/s2/favicons?domain={domain}&sz=128"
    except:
        return None

# NEW: Track session time
def update_session_time(user_id, seconds):
    sessions = load_data(SESSIONS_FILE)
    if user_id not in sessions:
        sessions[user_id] = {'total_time': 0, 'last_updated': datetime.now().isoformat()}
    sessions[user_id]['total_time'] += seconds
    sessions[user_id]['last_updated'] = datetime.now().isoformat()
    save_data(SESSIONS_FILE, sessions)
    return sessions[user_id]['total_time']

def get_session_time(user_id):
    sessions = load_data(SESSIONS_FILE)
    return sessions.get(user_id, {}).get('total_time', 0)

init_files()

@app.route('/')
def index():
    return redirect('/dashboard' if 'user_id' in session else '/login')

@app.route('/login')
def login():
    return render_template('login.html')

@app.route('/register')
def register():
    return render_template('register.html')

@app.route('/dashboard')
@login_required
def dashboard():
    return render_template('dashboard.html', user_id=session['user_id'])

@app.route('/api/register', methods=['POST'])
def api_register():
    data = request.json
    users = load_data(USERS_FILE)
    if data['user_id'] in users:
        return jsonify({'success': False, 'message': 'User exists'}), 400
    users[data['user_id']] = {
        'email': data['email'],
        'phone': data['phone'],
        'password': hash_pwd(data['password'])
    }
    save_data(USERS_FILE, users)
    return jsonify({'success': True})

@app.route('/api/login', methods=['POST'])
def api_login():
    data = request.json
    users = load_data(USERS_FILE)
    login_id = data['login_id']
    password = hash_pwd(data['password'])
    for uid, udata in users.items():
        if (uid == login_id or udata['email'] == login_id or udata['phone'] == login_id) and udata['password'] == password:
            session['user_id'] = uid
            session['login_time'] = datetime.now().isoformat()
            return jsonify({'success': True})
    return jsonify({'success': False, 'message': 'Invalid credentials'}), 401

@app.route('/api/logout', methods=['POST'])
def api_logout():
    session.clear()
    return jsonify({'success': True})

@app.route('/api/boards', methods=['GET'])
@login_required
def get_boards():
    boards = load_data(BOARDS_FILE)
    return jsonify(boards.get(session['user_id'], {}))

# FIXED SEARCH API - Now with better logging and guaranteed to work
@app.route('/api/boards/search', methods=['POST'])
@login_required
def search_boards():
    try:
        data = request.json
        query = data.get('query', '').strip().lower()

        boards = load_data(BOARDS_FILE)
        user_boards = boards.get(session['user_id'], {})

        print(f"\n[SEARCH API] User: {session['user_id']}")
        print(f"[SEARCH API] Query: '{query}'")
        print(f"[SEARCH API] Total boards: {len(user_boards)}")

        # If empty query, return all boards
        if not query:
            print(f"[SEARCH API] Empty query - returning all boards")
            return jsonify(user_boards)

        results = {}

        for board_id, board in user_boards.items():
            board_name = board.get('name', '').lower()
            board_desc = board.get('description', '').lower()

            # Check board name
            if query in board_name:
                results[board_id] = board
                print(f"[SEARCH API] ✓ Match in name: '{board['name']}'")
                continue

            # Check description
            if query in board_desc:
                results[board_id] = board
                print(f"[SEARCH API] ✓ Match in desc: '{board['name']}'")
                continue

            # Check resources
            for resource in board.get('resources', []):
                if (query in resource.get('title', '').lower() or 
                    query in resource.get('url', '').lower() or 
                    query in resource.get('notes', '').lower()):
                    results[board_id] = board
                    print(f"[SEARCH API] ✓ Match in resource: '{board['name']}'")
                    break

        print(f"[SEARCH API] Found {len(results)} results\n")
        return jsonify(results)

    except Exception as e:
        print(f"[SEARCH API] ERROR: {str(e)}")
        return jsonify({'error': str(e)}), 500

# NEW: Update session time
@app.route('/api/session/time', methods=['POST'])
@login_required
def update_time():
    data = request.json
    seconds = data.get('seconds', 0)
    total_time = update_session_time(session['user_id'], seconds)
    return jsonify({'success': True, 'total_time': total_time})

@app.route('/api/boards', methods=['POST'])
@login_required
def create_board():
    data = request.json
    boards = load_data(BOARDS_FILE)
    user_id = session['user_id']
    if user_id not in boards:
        boards[user_id] = {}
    board_id = str(uuid.uuid4())[:8]
    boards[user_id][board_id] = {
        'name': data['name'],
        'description': data.get('description', ''),
        'created': datetime.now().isoformat(),
        'resources': []
    }
    save_data(BOARDS_FILE, boards)
    return jsonify({'success': True, 'board_id': board_id})

@app.route('/api/boards/<board_id>', methods=['DELETE'])
@login_required
def delete_board(board_id):
    boards = load_data(BOARDS_FILE)
    user_id = session['user_id']
    if user_id in boards and board_id in boards[user_id]:
        for res in boards[user_id][board_id].get('resources', []):
            if res.get('filename'):
                fp = os.path.join(app.config['UPLOAD_FOLDER'], res['filename'])
                if os.path.exists(fp):
                    os.remove(fp)
        del boards[user_id][board_id]
        save_data(BOARDS_FILE, boards)
        return jsonify({'success': True})
    return jsonify({'success': False}), 404

@app.route('/api/boards/<board_id>/resources', methods=['POST'])
@login_required
def add_resource(board_id):
    data = request.json
    boards = load_data(BOARDS_FILE)
    user_id = session['user_id']
    if user_id not in boards or board_id not in boards[user_id]:
        return jsonify({'success': False}), 404

    resource = {
        'id': str(uuid.uuid4())[:8],
        'title': data['title'],
        'url': data.get('url', ''),
        'type': data['type'],
        'status': 'Not Started',
        'notes': data.get('notes', ''),
        'created': datetime.now().isoformat(),
        'watch_time': 0,
        'duration': 0,
        'progress': 0,
        'clicks': 0,
        'last_accessed': None
    }

    if data.get('url'):
        resource['thumbnail'] = get_thumbnail_url(data['url'], data['type'])

    if data['type'] == 'video':
        youtube_id = extract_youtube_id(data.get('url', ''))
        if youtube_id:
            resource['youtube_id'] = youtube_id
            resource['is_youtube'] = True

    if data['type'] == 'pdf':
        resource['filename'] = data.get('filename', '')
        resource['total_pages'] = data.get('total_pages', 0)
        resource['current_page'] = 0

    boards[user_id][board_id]['resources'].append(resource)
    save_data(BOARDS_FILE, boards)
    return jsonify({'success': True, 'resource': resource})

@app.route('/api/boards/<board_id>/resources/<resource_id>/track-click', methods=['POST'])
@login_required
def track_click(board_id, resource_id):
    boards = load_data(BOARDS_FILE)
    user_id = session['user_id']

    if user_id not in boards or board_id not in boards[user_id]:
        return jsonify({'success': False}), 404

    for i, res in enumerate(boards[user_id][board_id]['resources']):
        if res['id'] == resource_id:
            boards[user_id][board_id]['resources'][i]['clicks'] = res.get('clicks', 0) + 1
            boards[user_id][board_id]['resources'][i]['last_accessed'] = datetime.now().isoformat()

            clicks = boards[user_id][board_id]['resources'][i]['clicks']
            if clicks >= 3:
                boards[user_id][board_id]['resources'][i]['status'] = 'Completed'
                boards[user_id][board_id]['resources'][i]['progress'] = 100
            elif clicks >= 1:
                boards[user_id][board_id]['resources'][i]['status'] = 'In Progress'
                boards[user_id][board_id]['resources'][i]['progress'] = min(clicks * 30, 90)

            save_data(BOARDS_FILE, boards)
            return jsonify({'success': True, 'resource': boards[user_id][board_id]['resources'][i]})

    return jsonify({'success': False}), 404

@app.route('/api/boards/<board_id>/resources/<resource_id>/video-progress', methods=['POST'])
@login_required
def update_video_progress(board_id, resource_id):
    data = request.json
    boards = load_data(BOARDS_FILE)
    user_id = session['user_id']

    if user_id not in boards or board_id not in boards[user_id]:
        return jsonify({'success': False}), 404

    for i, res in enumerate(boards[user_id][board_id]['resources']):
        if res['id'] == resource_id:
            watch_time = data.get('watch_time', 0)
            duration = data.get('duration', 0)

            boards[user_id][board_id]['resources'][i]['watch_time'] = watch_time
            boards[user_id][board_id]['resources'][i]['duration'] = duration
            boards[user_id][board_id]['resources'][i]['last_accessed'] = datetime.now().isoformat()

            if duration > 0:
                progress_pct = (watch_time / duration) * 100
                boards[user_id][board_id]['resources'][i]['progress'] = int(progress_pct)

                if progress_pct >= 95:
                    boards[user_id][board_id]['resources'][i]['status'] = 'Completed'
                elif progress_pct > 5:
                    boards[user_id][board_id]['resources'][i]['status'] = 'In Progress'
                else:
                    boards[user_id][board_id]['resources'][i]['status'] = 'Not Started'

            save_data(BOARDS_FILE, boards)
            return jsonify({'success': True, 'resource': boards[user_id][board_id]['resources'][i]})

    return jsonify({'success': False}), 404

@app.route('/api/boards/<board_id>/resources/<resource_id>', methods=['PUT'])
@login_required
def update_resource(board_id, resource_id):
    data = request.json
    boards = load_data(BOARDS_FILE)
    user_id = session['user_id']
    if user_id not in boards or board_id not in boards[user_id]:
        return jsonify({'success': False}), 404

    for i, res in enumerate(boards[user_id][board_id]['resources']):
        if res['id'] == resource_id:
            if 'current_page' in data:
                boards[user_id][board_id]['resources'][i]['current_page'] = data['current_page']
                if res.get('total_pages', 0) > 0:
                    progress = int((data['current_page'] / res['total_pages']) * 100)
                    boards[user_id][board_id]['resources'][i]['progress'] = min(progress, 100)
                    if boards[user_id][board_id]['resources'][i]['progress'] >= 100:
                        boards[user_id][board_id]['resources'][i]['status'] = 'Completed'
                    elif boards[user_id][board_id]['resources'][i]['progress'] > 0:
                        boards[user_id][board_id]['resources'][i]['status'] = 'In Progress'

            boards[user_id][board_id]['resources'][i]['updated'] = datetime.now().isoformat()
            save_data(BOARDS_FILE, boards)
            return jsonify({'success': True, 'resource': boards[user_id][board_id]['resources'][i]})
    return jsonify({'success': False}), 404

@app.route('/api/boards/<board_id>/resources/<resource_id>', methods=['DELETE'])
@login_required
def delete_resource(board_id, resource_id):
    boards = load_data(BOARDS_FILE)
    user_id = session['user_id']
    if user_id in boards and board_id in boards[user_id]:
        for res in boards[user_id][board_id]['resources']:
            if res['id'] == resource_id and res.get('filename'):
                fp = os.path.join(app.config['UPLOAD_FOLDER'], res['filename'])
                if os.path.exists(fp):
                    os.remove(fp)
        boards[user_id][board_id]['resources'] = [r for r in boards[user_id][board_id]['resources'] if r['id'] != resource_id]
        save_data(BOARDS_FILE, boards)
        return jsonify({'success': True})
    return jsonify({'success': False}), 404

@app.route('/api/upload-pdf', methods=['POST'])
@login_required
def upload_pdf():
    if 'pdf' not in request.files:
        return jsonify({'success': False, 'message': 'No file'}), 400
    file = request.files['pdf']
    if file.filename == '' or not allowed_file(file.filename):
        return jsonify({'success': False, 'message': 'Invalid file'}), 400
    filename = secure_filename(file.filename)
    unique_filename = f"{uuid.uuid4().hex[:8]}_{filename}"
    filepath = os.path.join(app.config['UPLOAD_FOLDER'], unique_filename)
    file.save(filepath)
    return jsonify({'success': True, 'filename': unique_filename})

@app.route('/uploads/<filename>')
@login_required
def uploaded_file(filename):
    return send_from_directory(app.config['UPLOAD_FOLDER'], filename)

@app.route('/api/exams', methods=['GET'])
@login_required
def get_exams():
    exams = load_data(EXAMS_FILE)
    return jsonify(exams.get(session['user_id'], {}))

@app.route('/api/exams', methods=['POST'])
@login_required
def create_exam():
    data = request.json
    exams = load_data(EXAMS_FILE)
    user_id = session['user_id']
    if user_id not in exams:
        exams[user_id] = {}
    exam_id = str(uuid.uuid4())[:8]
    exams[user_id][exam_id] = {
        'name': data['name'],
        'date': data['date'],
        'subjects': data.get('subjects', []),
        'status': 'Preparing',
        'progress': 0,
        'questions': [],
        'created': datetime.now().isoformat()
    }
    save_data(EXAMS_FILE, exams)
    return jsonify({'success': True, 'exam_id': exam_id})

@app.route('/api/exams/<exam_id>', methods=['PUT'])
@login_required
def update_exam(exam_id):
    data = request.json
    exams = load_data(EXAMS_FILE)
    user_id = session['user_id']
    if user_id in exams and exam_id in exams[user_id]:
        if 'progress' in data:
            exams[user_id][exam_id]['progress'] = data['progress']
            if data['progress'] >= 100:
                exams[user_id][exam_id]['status'] = 'Ready'
        save_data(EXAMS_FILE, exams)
        return jsonify({'success': True})
    return jsonify({'success': False}), 404

@app.route('/api/exams/<exam_id>', methods=['DELETE'])
@login_required
def delete_exam(exam_id):
    exams = load_data(EXAMS_FILE)
    user_id = session['user_id']
    if user_id in exams and exam_id in exams[user_id]:
        del exams[user_id][exam_id]
        save_data(EXAMS_FILE, exams)
        return jsonify({'success': True})
    return jsonify({'success': False}), 404

@app.route('/api/exams/<exam_id>/questions', methods=['GET'])
@login_required
def get_exam_questions(exam_id):
    exams = load_data(EXAMS_FILE)
    user_id = session['user_id']
    if user_id in exams and exam_id in exams[user_id]:
        return jsonify(exams[user_id][exam_id].get('questions', []))
    return jsonify([])

@app.route('/api/exams/<exam_id>/questions', methods=['POST'])
@login_required
def add_exam_question(exam_id):
    data = request.json
    exams = load_data(EXAMS_FILE)
    user_id = session['user_id']
    if user_id not in exams or exam_id not in exams[user_id]:
        return jsonify({'success': False}), 404

    if 'questions' not in exams[user_id][exam_id]:
        exams[user_id][exam_id]['questions'] = []

    question = {
        'id': str(uuid.uuid4())[:8],
        'question': data['question'],
        'answer': data['answer'],
        'created': datetime.now().isoformat()
    }

    exams[user_id][exam_id]['questions'].append(question)
    save_data(EXAMS_FILE, exams)
    return jsonify({'success': True, 'question': question})

@app.route('/api/exams/<exam_id>/questions/<question_id>', methods=['DELETE'])
@login_required
def delete_exam_question(exam_id, question_id):
    exams = load_data(EXAMS_FILE)
    user_id = session['user_id']
    if user_id in exams and exam_id in exams[user_id]:
        if 'questions' in exams[user_id][exam_id]:
            exams[user_id][exam_id]['questions'] = [
                q for q in exams[user_id][exam_id]['questions'] 
                if q['id'] != question_id
            ]
            save_data(EXAMS_FILE, exams)
            return jsonify({'success': True})
    return jsonify({'success': False}), 404

@app.route('/api/analytics', methods=['GET'])
@login_required
def get_analytics():
    boards = load_data(BOARDS_FILE)
    exams = load_data(EXAMS_FILE)
    user_id = session['user_id']

    user_boards = boards.get(user_id, {})
    user_exams = exams.get(user_id, {})

    total_resources = 0
    completed_resources = 0
    in_progress_resources = 0
    not_started_resources = 0
    total_pdfs = 0
    total_videos = 0
    total_links = 0
    avg_pdf_progress = 0
    avg_video_progress = 0
    pdf_progress_sum = 0
    video_progress_sum = 0

    for board in user_boards.values():
        for resource in board.get('resources', []):
            total_resources += 1
            if resource['type'] == 'pdf':
                total_pdfs += 1
                pdf_progress_sum += resource.get('progress', 0)
            elif resource['type'] == 'video':
                total_videos += 1
                video_progress_sum += resource.get('progress', 0)
            else:
                total_links += 1

            if resource['status'] == 'Completed':
                completed_resources += 1
            elif resource['status'] == 'In Progress':
                in_progress_resources += 1
            else:
                not_started_resources += 1

    if total_pdfs > 0:
        avg_pdf_progress = pdf_progress_sum / total_pdfs
    if total_videos > 0:
        avg_video_progress = video_progress_sum / total_videos

    overall_progress = (completed_resources / total_resources * 100) if total_resources > 0 else 0

    # NEW: Get session time
    session_time = get_session_time(user_id)

    return jsonify({
        'total_boards': len(user_boards),
        'total_resources': total_resources,
        'total_pdfs': total_pdfs,
        'total_videos': total_videos,
        'total_links': total_links,
        'completed': completed_resources,
        'in_progress': in_progress_resources,
        'not_started': not_started_resources,
        'overall_progress': round(overall_progress, 1),
        'avg_pdf_progress': round(avg_pdf_progress, 1),
        'avg_video_progress': round(avg_video_progress, 1),
        'total_exams': len(user_exams),
        'session_time': session_time  # NEW
    })

if __name__ == '__main__':
    print("="*60)
    print("🚀 Study Tracker - FINAL FIXED VERSION")
    print("="*60)
    print("✅ FIXED: Search with logging")
    print("✅ NEW: Session time tracking")
    print("="*60)
    print("URL: http://localhost:5000")
    print("="*60)
    app.run(debug=True, port=5000)
