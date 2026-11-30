EXPENSE_CATEGORIES = ("Home", "Food", "Transport", "Personal", "Leisure", "Other")

_LEGACY_CATEGORY_GROUPS = {
    "housing": "Home",
    "home": "Home",
    "utilities": "Home",
    "food": "Food",
    "groceries": "Food",
    "restaurants": "Food",
    "dining": "Food",
    "transport": "Transport",
    "public transport": "Transport",
    "fuel": "Transport",
    "taxi": "Transport",
    "personal": "Personal",
    "health": "Personal",
    "clothing": "Personal",
    "education": "Personal",
    "leisure": "Leisure",
    "subscriptions": "Leisure",
    "entertainment": "Leisure",
    "travel": "Leisure",
}


def get_expense_category_group(category: str) -> str:
    group = category.split(" / ", maxsplit=1)[0].strip()
    if group in EXPENSE_CATEGORIES:
        return group
    return _LEGACY_CATEGORY_GROUPS.get(group.casefold(), "Other")
