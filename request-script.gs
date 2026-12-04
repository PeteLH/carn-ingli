/**
 * Carn Ingli Walk: "Ask to join" requests.
 * Runs in your own Google account. When someone fills in the form on the site,
 * this emails you their name and how to reach them. Nothing is stored publicly.
 *
 * Setup (once):
 *  1. script.google.com > New project > paste this file over the sample code.
 *  2. Deploy > New deployment > type: Web app.
 *     Execute as: Me.   Who has access: Anyone.
 *  3. Copy the web app address (it ends in /exec).
 *  4. On the site: Admin > Ask to join button > paste the address > Save.
 */
var SITE = "https://chepmaswalk.co.uk/";
var MAX_PER_DAY = 20;   // spam guard
var SEND_TO = "";       // where requests are emailed. Leave blank to use the Google account that owns this script.
                        // Fill this in only in your own copy on script.google.com, not in the public repo.

function clean_(v, max) {
  return String(v == null ? "" : v).replace(/[\r\n\t]+/g, " ").trim().slice(0, max);
}

function doPost(e) {
  try {
    var d = JSON.parse((e && e.postData && e.postData.contents) || "{}");
    if (d.website) return done_();                 // hidden field: only bots fill it in
    var name = clean_(d.name, 60), contact = clean_(d.contact, 120), note = clean_(d.note, 300);
    if (!name || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(contact)) return done_();

    var props = PropertiesService.getScriptProperties();
    var day = Utilities.formatDate(new Date(), "UTC", "yyyy-MM-dd");
    var n = props.getProperty("day") === day ? Number(props.getProperty("count") || 0) : 0;
    if (n >= MAX_PER_DAY) return done_();
    props.setProperties({ day: day, count: String(n + 1) });

    MailApp.sendEmail({
      to: SEND_TO || Session.getEffectiveUser().getEmail(),
      subject: "Carn Ingli: " + name + " is asking to join",
      body: name + " is asking for a link to the Carn Ingli site.\n\n" +
            "Their email: " + contact + "\n" +
            (note ? "They said: " + note + "\n" : "") +
            "\nTo let them in, open the Admin panel and make a one-time link:\n" + SITE + "#admin\n"
    });
  } catch (err) {}
  return done_();
}

function doGet() { return ContentService.createTextOutput("Carn Ingli request form is running."); }
function done_() { return ContentService.createTextOutput("ok"); }
