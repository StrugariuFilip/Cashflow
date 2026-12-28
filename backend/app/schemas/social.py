from datetime import datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator


class FriendRequestCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    user_id: int = Field(gt=0)


class FriendRequestResponse(BaseModel):
    id: int
    user_id: int
    name: str
    created_at: datetime


class FriendSearchResponse(BaseModel):
    user_id: int
    name: str
    relationship: Literal["none", "outgoing", "incoming", "friends"]
    avatar_data: str | None = None
    equipped_title_id: str | None = None
    equipped_profile_frame_id: str | None = None


class FriendProfileResponse(BaseModel):
    user_id: int
    first_name: str
    last_name: str
    avatar_data: str | None
    total_xp: int
    transaction_count: int
    savings_entry_count: int
    total_savings: Decimal
    total_spending: Decimal
    equipped_title_id: str | None = None
    equipped_profile_frame_id: str | None = None


class FriendResponse(BaseModel):
    user_id: int
    first_name: str
    last_name: str
    avatar_data: str | None
    since: datetime
    equipped_title_id: str | None = None
    equipped_profile_frame_id: str | None = None


class SocialGroupCreate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")

    name: str = Field(min_length=1, max_length=80)
    description: str | None = Field(default=None, max_length=240)
    group_type: Literal["savings", "spending"]
    target_amount: Decimal = Field(gt=0, max_digits=12, decimal_places=2)
    category: Literal["Home", "Food", "Transport", "Personal", "Leisure", "Other"] | None = None
    member_ids: list[int] = Field(default_factory=list, max_length=20)

    @model_validator(mode="after")
    def spending_group_requires_category(self):
        if self.group_type == "spending" and self.category is None:
            raise ValueError("Choose a category for a shared spending limit.")
        if self.group_type == "savings" and self.category is not None:
            raise ValueError("Savings goals do not use a spending category.")
        return self


class SocialGroupActivityCreate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")

    amount: Decimal = Field(gt=0, max_digits=12, decimal_places=2)
    description: str | None = Field(default=None, max_length=240)


class SocialGroupMemberResponse(BaseModel):
    user_id: int
    first_name: str
    last_name: str
    avatar_data: str | None
    role: str
    equipped_title_id: str | None = None
    equipped_profile_frame_id: str | None = None
    contributed_amount: Decimal = Decimal("0.00")


class SocialGroupActivityResponse(BaseModel):
    id: int
    user_id: int
    name: str
    activity_type: str
    amount: Decimal
    description: str | None
    created_at: datetime
    avatar_data: str | None = None
    equipped_profile_frame_id: str | None = None
    equipped_title_id: str | None = None


class SocialGroupResponse(BaseModel):
    id: int
    name: str
    description: str | None
    group_type: str
    target_amount: Decimal
    category: str | None
    total_contributed: Decimal
    current_period_spending: Decimal
    progress_percentage: float
    members: list[SocialGroupMemberResponse]
    former_members: list[SocialGroupMemberResponse] = Field(default_factory=list)
    created_at: datetime


class SocialGroupDetailResponse(SocialGroupResponse):
    activities: list[SocialGroupActivityResponse] = Field(default_factory=list)


class SocialGroupInviteResponse(BaseModel):
    id: int
    group_id: int
    group_name: str
    group_type: str
    category: str | None
    target_amount: Decimal
    inviter_name: str
    created_at: datetime


class SocialGroupInviteCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    user_ids: list[int] = Field(min_length=1, max_length=20)


class SocialGroupInviteStatusResponse(BaseModel):
    id: int
    group_id: int
    group_name: str
    group_type: str
    invited_user_id: int
    invitee_name: str
    status: str
    created_at: datetime
