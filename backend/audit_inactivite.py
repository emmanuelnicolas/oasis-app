"""Simulation en lecture seule. Exécuter depuis backend avec python audit_inactivite.py.
Utilise MONGO_URL et DB_NAME du backend. Aucun courriel ni effacement.
Les seuils sont des hypothèses et n'autorisent aucune suppression.
"""
import os
from dotenv import load_dotenv
from pymongo import MongoClient


def pipeline():
    end = {"$dateAdd": {"startDate": "$last_active_at", "unit": "month", "amount": 24}}
    reminder = {"$dateSubtract": {"startDate": end, "unit": "day", "amount": 30}}
    return [{"$group": {"_id": {"$switch": {
        "branches": [
            {"case": {"$ne": [{"$type": "$last_active_at"}, "date"]},
             "then": "Date inconnue - exclu"},
            {"case": {"$gt": ["$last_active_at", "$$NOW"]},
             "then": "Date future - exclu"},
            {"case": {"$lte": [end, "$$NOW"]}, "then": "24 mois atteints - examen manuel"},
            {"case": {"$lte": [reminder, "$$NOW"]}, "then": "Echeance dans 30 jours ou moins"},
        ], "default": "Sous le seuil"
    }}, "n": {"$sum": 1}}}, {"$sort": {"_id": 1}}]


if __name__ == "__main__":
    load_dotenv()
    with MongoClient(os.environ["MONGO_URL"], serverSelectionTimeoutMS=10000) as client:
        print("Simulation uniquement - aucun compte modifie")
        for group in client[os.environ["DB_NAME"]].users.aggregate(pipeline()):
            print(group["_id"], group["n"])
