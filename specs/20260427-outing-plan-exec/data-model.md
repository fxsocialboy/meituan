# Data Model: Local Outing Planning and Execution Agent

## Entities

### 1. UserRequest
| Field | Type | Required | Notes |
|---|---|---:|---|
| requestId | string | yes | Local trace identifier |
| rawText | string | yes | Original natural-language input |
| scenarioHint | enum(family, friends, unknown) | no | Parsed or inferred scenario |
| preferredStartTime | string | no | Defaults to an afternoon recommendation |
| durationHours | number | yes | Must stay within 4-6 hours |
| maxDistanceKm | number | yes | Encodes “nearby” |
| status | enum(received, planned, confirmed, executed, failed) | yes | Request lifecycle |

### 2. GroupProfile
| Field | Type | Required | Notes |
|---|---|---:|---|
| groupType | enum(family, friends) | yes | Primary segmentation |
| adults | number | yes | Group count |
| children | number | yes | Includes family child scenario |
| childAges | number[] | no | Example: [5] |
| dietaryNotes | string[] | no | Example: dieting-friendly |
| socialNotes | string[] | no | Example: mixed-gender group |

### 3. ActivityOption
| Field | Type | Required | Notes |
|---|---|---:|---|
| activityId | string | yes | Fixture key |
| name | string | yes | Display name |
| type | string | yes | Playground, exhibition, citywalk, snack street |
| suitableFor | string[] | yes | Family, friends, child-friendly, adults |
| durationMinutes | number | yes | Used in itinerary fit |
| distanceKm | number | yes | Nearby filter |
| bookingRequired | boolean | yes | Execution behavior |

### 4. RestaurantOption
| Field | Type | Required | Notes |
|---|---|---:|---|
| restaurantId | string | yes | Fixture key |
| name | string | yes | Display name |
| cuisine | string | yes | Restaurant type |
| dietaryTags | string[] | yes | Includes light/dieting-friendly tags |
| capacityState | enum(available, limited, full) | yes | Availability summary |
| queueMinutes | number | yes | Queue estimate |
| distanceKm | number | yes | Nearby filter |

### 5. PlanCandidate
| Field | Type | Required | Notes |
|---|---|---:|---|
| planId | string | yes | Stable plan reference |
| title | string | yes | Human-readable plan name |
| steps | PlanStep[] | yes | Ordered itinerary |
| suitabilityScore | number | yes | Ranking score |
| fallbackLevel | enum(primary, fallback) | yes | Main or fallback plan |
| reservationNeeded | boolean | yes | Derived from restaurant/activity |
| shareMessage | string | yes | User-facing summary |

### 6. PlanStep
| Field | Type | Required | Notes |
|---|---|---:|---|
| stepId | string | yes | Ordered item id |
| stepType | enum(activity, meal, transit, add_on) | yes | Itinerary component |
| targetId | string | yes | Links to activity/restaurant/add-on |
| startTime | string | yes | Planned start |
| endTime | string | yes | Planned end |
| notes | string[] | no | Fit, queue, reservation, or diet notes |

### 7. ExecutionAction
| Field | Type | Required | Notes |
|---|---|---:|---|
| actionId | string | yes | Action trace id |
| actionType | enum(queue, reserve_restaurant, book_activity, order_addon) | yes | Executable step |
| planId | string | yes | Parent plan |
| status | enum(pending, succeeded, failed, skipped) | yes | Result state |
| referenceId | string | no | Mock external id |
| failureReason | string | no | Present on failure |

## Relationships
- One `UserRequest` produces one `GroupProfile` and one or more `PlanCandidate` records.
- Each `PlanCandidate` contains multiple ordered `PlanStep` entries.
- A `PlanCandidate` may generate zero or more `ExecutionAction` records after confirmation.
- `PlanStep.targetId` links to either an `ActivityOption`, `RestaurantOption`, or add-on record.

## Validation Rules
- `durationHours` must be between 4 and 6 inclusive.
- `groupType=family` requires at least one child-friendly activity option.
- `dietaryNotes` containing dieting-related preferences requires at least one restaurant dietary tag match.
- `groupType=friends` requires options marked suitable for adult social groups.
- A `primary` plan must include at least one activity step and one meal step.
- Execution cannot start unless the selected `PlanCandidate` status is confirmed.

## State Transitions
- `UserRequest`: received -> planned -> confirmed -> executed
- `UserRequest`: received -> planned -> failed
- `ExecutionAction`: pending -> succeeded
- `ExecutionAction`: pending -> failed
- `ExecutionAction`: pending -> skipped

## Derived Views
- **Reviewer View**: formatted itinerary with fit notes, availability, queue requirement, and share message.
- **Execution Summary View**: grouped action results with successes, failures, and next-step guidance.