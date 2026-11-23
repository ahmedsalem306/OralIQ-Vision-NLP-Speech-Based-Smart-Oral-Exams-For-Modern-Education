# OralIQ

**Live website:** https://oralliq.com

OralIQ is an Arabic-first platform for spoken exams. Lecturers create questions, students answer
by voice, and lecturers review the transcript, grading status and monitoring indicators. The web
interface supports Arabic and English.

## Code for the mobile developer

- `frontend/src/pages/ExamRoom.tsx`: the current exam-room flow, camera and spoken controls.
- `frontend/src/lib/examMicrophone.ts` and `answerGate.ts`: answer capture and dialogue separation.
- `frontend/src/lib/gazeHold.ts`: timing for gaze indicators.
- `frontend/src/components/AnswerSheet.tsx`: the results report.
- `frontend/public/khokha/`: the character's video clips and microphone worklet.
- `backend/app/api/endpoints/`: HTTP endpoints, including exams, questions, results and login.
- `backend/app/services/khokha_dialogue.py`: recognition of short character commands.
- `backend/local.env.example`: server configuration reference. Never commit real credentials.

The web frontend uses `/api/v1` on the live origin. Mobile clients can use the same API at
`https://oralliq.com/api/v1` and should follow the existing authenticated endpoint contracts.
Voice commands depend on microphone access and speech recognition; clients should offer a
fallback if permission or recognition fails. Looking away is a review indicator, not proof of
cheating. Audio may be processed by a configured external transcription provider; refer to the
deployed privacy policy for current data handling.

## Local development

The frontend uses Node.js and the backend uses Python. Configure dependencies and environment
variables before starting either service; keep actual keys in local files excluded by `.gitignore`.

```sh
cd frontend
npm ci
npm run dev
```

```sh
cd backend
python -m venv venv
# Activate the virtual environment, then:
pip install -r requirements.txt
# Copy local.env.example to local.env and configure it for your environment.
uvicorn app.main:app --reload
```

The bundled character clips are application assets. Do not add student recordings, identity
data, database dumps or environment secrets to this repository.
