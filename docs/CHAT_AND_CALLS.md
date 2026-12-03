# In-app chat and voice calls

People on a booking talk through HatidKo instead of sharing phone numbers.

| Booking | Who is in the thread | Who can call whom |
|---|---|---|
| Ride, Padala, Pabili | Customer and rider | Customer ⇄ rider |
| Marketplace order | Customer, store and (once assigned) rider | Any two of them |

## Where it appears

- **Customer:** booking page. The rider card has **Call** and **Message**. Marketplace orders show a store card until a rider is assigned. Chat opens at `#/chat/<bookingId>`.
- **Driver:** active job and navigation sheet (customer card). Chat opens at `#/driver/chat/<bookingId>`.
- **Vendor:** each open order card has **Message**, **Call customer** and, when a real rider is assigned, **Call rider**. Chat opens at `#/vendor/chat/<bookingId>`.
- Chat buttons show an orange unread badge. A new message shows a toast anywhere in the app.
- Incoming calls ring on any screen of the app (generated ringtone, plus vibration once the user has tapped the page). A call can be minimised to a pill at the top while the user looks at the map or chat.

## How it works

- **Chat** is stored in MySQL (`booking_messages`, with read markers in `booking_chat_reads`).
  - The chat screen fetches new messages every 1.5 s, and `/api/v1/sync` flags unread messages app-wide every 2 s.
  - A thread can be sent to only while the booking is active, and a ride only after a rider accepts. It stays readable afterwards.
- **Calls:**
  - The call state lives in `booking_calls` (`ringing → active → ended | missed | declined | cancelled`) and reaches the other person through `/sync`.
  - The audio goes through **LiveKit** at `livekit.url`.
  - Each person gets a short-lived room token from the server: a JWT signed with `livekit.apiSecret`, valid for one room, microphone only. **The API secret never reaches the browser.**
  - The browser SDK (`livekit-client` 2.26.2) is loaded only when a call starts.
- Unanswered calls become **missed** after `livekit.ringSeconds` (30). The server then closes the LiveKit room. Calls also end after `maxCallSeconds` (1 hour).
- Every call is logged in the chat ("You called · 2:31", "Missed call from …", "Call declined").
- **Demo mode:** simulated riders and stores send a labelled "Simulated reply" in chat. They can't take calls; the app says so.

## Settings (`.env`, already present)

```ini
livekit.url = 'wss://…'          # browser connects here
livekit.apiUrl = 'https://…'     # server-side room management
livekit.apiKey = '…'
livekit.apiSecret = '…'          # keep private
livekit.ringSeconds = 30
```

`app/Config/LiveKit.php` holds the defaults. If `url`, `apiKey` or `apiSecret` is empty, calls are switched off (no call buttons in chat; the API returns 503), and chat still works.

## API

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/v1/comms/:booking/messages?after=N` | New messages, parties, read markers; marks the thread read |
| POST | `/api/v1/comms/:booking/messages` | `{ body }` (1–500 characters) |
| POST | `/api/v1/comms/:booking/calls` | `{ to: driver \| customer \| vendor }` → call + room token |
| POST | `/api/v1/comms/calls/:id/answer` | Callee answers → room token |
| POST | `/api/v1/comms/calls/:id/hangup` | Cancel, decline or end |
| GET | `/api/v1/comms/calls/:id/token` | Rejoin a live call (after a reload) |

Only the booking's parties get anything other than 404. Sending is limited to 30 messages a minute, and starting calls to 8 a minute.

## Requirements and limits

- **Microphones need HTTPS** (or `localhost`). Open the app through the Cloudflare tunnel or another HTTPS address on phones.
- **Call signalling is polled:** an incoming call appears within about 2 s, and a closed tab leaves its call ringing until it is missed.
- **No push notifications:** when the app is closed, nobody hears the ring. That would need Firebase Cloud Messaging; the keys are in `.env`, but it is not built.
- **No video, photos or voice notes:** chat is text only, and calls are audio only.
