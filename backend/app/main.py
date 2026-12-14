import logging

from fastapi import FastAPI, HTTPException
from sqlalchemy import text

from app.database import engine
from app.api.routes import router
from app.api.auth import router as auth_router
from app.api.users import router as users_router
from app.api.financial import router as financial_router
from app.api.social import router as social_router
from app.core.errors import register_error_handlers
from fastapi.middleware.cors import CORSMiddleware

app = FastAPI(title="CashFlow API")
logger = logging.getLogger(__name__)
register_error_handlers(app)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_origin_regex=r"https?://(localhost|127\.0\.0\.1)(:\d+)?$",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.include_router(router, prefix="/api/v1")
app.include_router(auth_router, prefix="/api/v1")
app.include_router(users_router, prefix="/api/v1")
app.include_router(financial_router, prefix="/api/v1")
app.include_router(social_router, prefix="/api/v1")

@app.get("/health")
def health_check():
    try:
        with engine.connect() as connection:
            connection.execute(text("SELECT 1"))
        return {"status": "ok", "database": "connected"}
    except Exception as exc:
        logger.exception("Health check failed")
        raise HTTPException(
            status_code=503,
            detail="Database is unavailable.",
        ) from exc
