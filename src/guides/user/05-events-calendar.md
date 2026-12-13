# Events & Community Calendar Guide

[Video walkthrough: Events (find, register, check in, host)](https://youtu.be/hNZp2k2x3Kw)

## What are Events in SpiritDAO?

Events are community gatherings organised by pods:
- **Registration**: free, or paid in $SYSTEM and/or $SELF
- **Attendance tracking**: QR code or manual check-in by the organiser
- **Completion certificates**: minted to attendees who checked in, once the organiser completes the event
- **Token-gated**: an event can require attendees to hold a specific token
- **Meeting rooms**: an event can be hosted in the app's own video room

---

## Event Types

### Free Events
- Anyone who can see the event can register
- Not the same as listing on the website: an event only appears on spiritdao.org if its organiser ticks *List on the public website* (see *Events on spiritdao.org* below)

### Token-Gated Events
- The organiser picks one token attendees must hold
- If you don't hold it, the event page shows **Cannot Register** and explains why

### Paid Events
- Priced in **$SYSTEM**, **$SELF**, or both
- $SYSTEM fees go to the event's fund recipient (a pod treasury or the organiser's wallet) and are refunded if the event is cancelled
- $SELF tickets are paid by **burning $SELF** (see below)

### $SELF-Priced Events
- Pay by **burning** your $SELF participation token
- $SELF is soulbound: it can only be earned and burned, never transferred
- A good way to **spend $SELF before it fades** (it loses value gradually over about 2 years after you earn it)
- Burned $SELF can't be refunded, even if the event is cancelled

### Virtual Events
- An organiser can choose **Use in-app conference room** instead of a physical location
- The event page then shows a **Meeting Room** card (see [Video Chat & Conferencing](08-video-chat-conferencing.md))

---

## Browsing Events

Go to **Events** from the home screen. The page has five tabs:

- **My Events**: events you've registered for
- **Attended**: events you were checked in to (see *Your Attendance History* below)
- **All Events**: every upcoming event you can see, with a search box
- **Calendar**: upcoming events grouped by date. Switch between **All Accessible** and **Registered Only**, and filter by pod
- **Past Events**: events that have already happened

![Upcoming events.](https://app.spiritdao.org/images/docs/events/01-events-list.png)

### Event Details
Click any event to see:
- Title, description, and image
- Date, time, and end time
- Location (physical, or the in-app meeting room)
- Price and requirements
- Organizer
- Tabs for **Overview**, **Agenda**, and **Attendees**
- **Share** and **Add to Calendar** (opens Google Calendar with the event filled in)

---

![An event: when, where, price, and Register.](https://app.spiritdao.org/images/docs/events/02-event-detail.png)

## Registering for Events

### Check Eligibility
**Requirements may include:**
- A required token
- A registration fee
- Available capacity

The event page tells you if you can't register: **Event is Full**, **Cannot Register** (you don't meet the requirements), or **Event has ended**.

### Registration Steps

1. Open the event and click **Register Now**
2. Review the date, location, fee, and available spots
3. Pay the fee, if there is one:
   - **$SYSTEM events:** tap **Approve Tokens & Register**
   - **$SELF events:** confirm the **burn**; the required $SELF is burned from your balance (never transferred)
4. You'll see **You're Registered!** and the organiser is notified

Gas is sponsored, so you only pay the event's token fee, if any.

![Registering: choose $SELF or $SYSTEM for paid events.](https://app.spiritdao.org/images/docs/events/03-register-modal.png)

### After Registration
- The event appears under **My Events**
- Your **Check-in QR Code** appears on the event page, with **Download QR Code**
- Use **Add to Calendar** to put it in Google Calendar
- You can **Cancel Registration** from the event page

---

## Attending Events

### Reminders
Registered attendees get an in-app notification (and a push notification, if you've turned them on) **7 days** and **24 hours** before the event. You can turn these off in your notification preferences.

### Check-In

**Physical events:**
1. Open the event and have your **Check-in QR Code** ready
2. The organiser scans it, or checks you in by hand from the attendee list

**Virtual events:**
- Join from the event's **Meeting Room** card. The organiser records check-ins from the check-in page

![Your check-in QR code.](https://app.spiritdao.org/images/docs/events/04-checkin-qr.png)

### After the Event

**If you were checked in:**
- When the organiser completes the event, an **event completion certificate** (NFT) is minted to you
- The event appears in your **Attended** tab

**If you missed it:**
- No completion certificate
- If you were there but weren't checked in, ask the organiser to check you in manually before they complete the event

### Your Attendance History
1. Go to **Events** page
2. Open the **Attended** tab
3. See every event you were checked in to, newest first
4. The summary at the top shows how many you've attended, and the tags you show up for most often

Only events where you were checked in appear here. Registering alone doesn't count.

---

## Creating Events

**Required:** the **Event Creation** permission in a pod that has the Events module turned on (pod leaders usually have it). If you have it, **Create Event** and **Manage Events** buttons appear on the Events page.

### Step 1: Open the Form
1. Go to **Events**
2. Click **Create Event**

### Step 2: Fill Event Details

**Event Title** and **Description** (required)

**Event Date** and **Event End Date & Time** (required)

**Location:**
- A physical location, OR
- **Use in-app conference room** to host it in the app's video room

**Organizing Pod** (required): the pod hosting the event

**Fund Recipient:** where $SYSTEM registration fees go: the organizing pod's treasury (default), another pod's treasury, or your wallet

**Max Attendees (Optional):** leave empty for unlimited

**Required Token (optional):** one token attendees must hold to register

**Tags:**
- Up to 6 short topic labels, separated by commas
- Example: `philosophy, workshop, online`
- Shown on the event card and on the website
- Help members find events like the ones they already attend

**List on the public website:**
- Off by default: events are visible to members only
- Tick it to show the event in **What's happening** on [spiritdao.org](https://spiritdao.org) and in the public calendar feed
- Shares the title, description, date and time, location, image, tags, host pod, and whether it's free or members only
- Registration still happens in the app
- Meeting links in the Location field are never shown on the website: a location like `https://meet.google.com/...` appears as **Online**. Members see the full location in the app
- The description is shown as written, so keep private links out of it

![Create an event: title, date, location, capacity, price.](https://app.spiritdao.org/images/docs/events/05-create-event.png)

### Step 3: Set Pricing

- **Free Event**
- **SYSTEM Token Payment**: price in $SYSTEM
- **SELF Token Payment**: price in $SELF, paid by **burning** the attendee's $SELF
- **Both SYSTEM & SELF Tokens**

Pricing in $SELF gives members a place to spend participation before it fades.

### Step 4: Create
1. Click **Create Event**
2. The event is created (gas is sponsored) and appears in the events list

You can add an event image, edit details, and add agenda items afterwards from **Manage Events**.

---

## Managing Your Events

### Manage Events
**Events → Manage Events** lists the events you organise, with registration totals, quick actions, and analytics. Open an event to:

- See **Event Registrations** and **Export Attendees**
- **Edit** the event (details, image, agenda)
- **Send Notification** to all registered attendees (up to 300 characters)
- Open **Check-in Management**
- **Cancel Event**: permanent. $SYSTEM fees are refunded automatically and attendees are notified. Burned $SELF can't be refunded

### Check-In Page
**Check-in Management** opens the check-in page:

- **Stats**: Registered, Checked In, Completed, Attendance Rate
- **Scan QR Code**: use your device's camera to scan an attendee's check-in QR code; they're checked in automatically
- **Manual check-in**: in the **Attendee List**, tap the check mark next to a registered attendee
- **Member Entry Code**: tap the QR button next to an attendee to show their code
- **Event Check-In QR Code**: a QR code for the event you can display or **Download QR Code**

### Completing the Event
Once at least one person is checked in, a **Complete** button appears on the check-in page. **Complete & Mint** marks the event complete and mints completion certificates to everyone who checked in. The event must have started first.

---

![Organizer tools: attendees, check-in, completion.](https://app.spiritdao.org/images/docs/events/07-organizer-manage.png)

## Community Calendar

### In the App
The **Calendar** tab on the Events page lists upcoming events by date. Toggle **All Accessible** / **Registered Only**, and filter by pod.

A month / week / day calendar of community events is also available at `app.spiritdao.org/calendar`.

![The community calendar, month view.](https://app.spiritdao.org/images/docs/events/06-calendar-month.png)

### Adding Events to Your Own Calendar

**One event:** open it and click **Add to Calendar** (Google Calendar).

**SpiritDAO public events (anyone):**
- Subscribe to `https://app.spiritdao.org/api/public/events.ics`
- Or click **Subscribe to calendar** on the spiritdao.org homepage
- Includes only events their organisers listed on the public website

The app has no button for subscribing to a feed of your own registered events.

---

## Events on spiritdao.org

The **What's happening** section on the [spiritdao.org](https://spiritdao.org) homepage shows two things side by side:
- **Upcoming events**: up to six events whose organisers ticked *List on the public website*. Each card links to the event in the app, where people register.
- **From the newsletter**: the three most recent issues of the SpiritDAO newsletter on [Paragraph](https://paragraph.com/@spiritdao).

Both update on their own. A newly listed event or a newly published newsletter issue appears within about 20 minutes, with nothing to add by hand. If either column has nothing to show, it's hidden, and if neither does, the section doesn't appear.

![What's happening on the spiritdao.org homepage.](https://app.spiritdao.org/images/docs/events/08-website-whats-happening.png)

---

## Best Practices

### For Event Organizers

**Plan Ahead:**
- Create events 2+ weeks in advance
- Give people time to register
- Prepare materials early

**Clear Communication:**
- Detailed description
- Specific location
- Clear requirements
- Use **Send Notification** for last-minute updates

**Manage Capacity:**
- Set realistic limits
- Consider venue size
- Factor in no-shows (10-20%)

**Follow Up:**
- Check everyone in, then complete the event so attendees get their certificates
- Thank attendees and share takeaways

### For Event Attendees

**Register Early:**
- Popular events fill up
- Add it to your calendar

**Respect RSVP:**
- Only register if you'll attend
- Cancel your registration if plans change

**Arrive Prepared:**
- Read event details
- Arrive on time
- Have your QR code ready

---

## Common Scenarios

### "Can't Register for Event"
**Possible causes:**
- You don't hold the required token
- Event is full
- Registration closed (the event has started)

**Solutions:**
- Check the requirements on the event page
- Contact the organizer

### "Missed Event Check-In"
- Contact the organizer and ask for a manual check-in
- This has to happen before they complete the event

### "Event Canceled"
- You're notified
- $SYSTEM fees are refunded automatically; burned $SELF is not

### "Wrong Date/Time"
**Double check:**
- Your device's timezone
- Calendar app settings
- Daylight saving time

---

## Troubleshooting

### QR Code Not Working
- Turn your screen brightness up
- Download the QR code and show the image
- Ask the organizer to check you in manually

### Registration Failed
- Make sure you have enough $SYSTEM or $SELF for the fee
- Refresh the page and try again after 30 seconds
- Sign out and back in to refresh your session

### Completion Certificate Not Received
- It's minted only after the organizer completes the event
- You must have been checked in
- Wait a minute and refresh

### Can't Find Event
- Check **Past Events** if it has already happened
- Use the search box on **All Events**
- It may require a token you don't hold
- Contact the event creator

---

**Events bring the community together. Participate and connect! 🎉**
