from datetime import date, datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

ExpenseCategory = Literal["Home", "Food", "Transport", "Personal", "Leisure", "Other"]


class SavingsGoalCreate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")

    title: str = Field(min_length=1, max_length=80)
    target_amount: Decimal = Field(gt=0, max_digits=12, decimal_places=2)
    target_date: date | None = None


class SavingsGoalUpdate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")

    title: str | None = Field(default=None, min_length=1, max_length=80)
    target_amount: Decimal | None = Field(default=None, gt=0, max_digits=12, decimal_places=2)
    target_date: date | None = None

    @model_validator(mode="after")
    def require_a_change(self):
        if not self.model_fields_set:
            raise ValueError("Provide at least one field to update.")
        if "title" in self.model_fields_set and self.title is None:
            raise ValueError("Title cannot be null.")
        if "target_amount" in self.model_fields_set and self.target_amount is None:
            raise ValueError("Target amount cannot be null.")
        return self


class GoalContribution(BaseModel):
    model_config = ConfigDict(extra="forbid")

    amount: Decimal = Field(gt=0, max_digits=12, decimal_places=2)
    description: str | None = Field(default=None, max_length=240)


class SavingsContributionResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    amount: Decimal
    description: str | None
    created_at: datetime


class SavingsGoalResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    title: str
    target_amount: Decimal
    current_amount: Decimal
    target_date: date | None
    created_at: datetime
    progress_percentage: float
    contributions: list[SavingsContributionResponse] = Field(default_factory=list)


class CategoryBudgetCreate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")

    category: ExpenseCategory
    monthly_limit: Decimal = Field(gt=0, max_digits=12, decimal_places=2)


class CategoryBudgetUpdate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")

    monthly_limit: Decimal = Field(gt=0, max_digits=12, decimal_places=2)


class CategoryBudgetResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    category: ExpenseCategory
    monthly_limit: Decimal
    spent_amount: Decimal
    remaining_amount: Decimal
    progress_percentage: float
    month: str
    is_shared: bool = False
    group_id: int | None = None
    group_name: str | None = None
    created_by: str | None = None
    member_names: list[str] = Field(default_factory=list)
