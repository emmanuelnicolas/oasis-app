from typing import Any, Dict


async def compute_ingredient_memory(db, user_id: str) -> Dict[str, Any]:
    """Les observations actuelles ne permettent pas d’isoler un ingrédient."""
    return {
        "positive_ingredients": [],
        "watch_ingredients": [],
        "confidence": 0,
        "correlations": [],
        "correlation_confidence": 0,
        "status": "insufficient_evidence",
    }
