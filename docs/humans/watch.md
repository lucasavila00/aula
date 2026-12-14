# Watch the video

To see what aula makes, open https://lucasavila00.github.io/aula/ and pick a language. The page of each language lists the videos made with aula in its repository. Click one to play it: the page narrates it in your browser.

Watching the video is the goal. The agent starts `aula web` and gives you its address. Open it in your browser. The page lists the videos. Click a video to play it.

While the page loads, a splash shows what it waits for (the engine, the list of videos and the narrator download) until the first picture. When the page opens, the first video is ready, paused at 0:00: the page builds it while you look at the list. Click play to watch it. A click on another video stops the video that plays and starts the new one at once. While a video plays, the screen does not dim or lock.

The page works on a phone, a tablet and a computer. Under the video (at its right on a computer) two tabs show the chapters and the transcript of the video, one at a time. Above the title of the video, a box shows the series and the place of the video in it ("Video 3 of 21"). Click it to open the list of videos in the box, and click it again to close it. Each chapter row shows the number on its chapter card, its title, its start and its length. Turn a phone to landscape to fill the screen with the video.

The transcript is the text of the parts that are ready, under the title of each chapter, with the time of each caption. The caption that plays is marked, and so is the word that is spoken. Click a time to play from there, or a word to play from that word. To mark the spoken word in the captions on the video too, open Settings, then Advanced, then Highlight spoken word, and pick On.

The controls are over the bottom of the picture. While the video plays, they hide after 3 seconds. Move the mouse, or tap the picture, to show them. With a mouse, a click on the picture plays or pauses. With touch, the middle of the picture has three buttons: back 10 seconds, play or pause, and forward 10 seconds. Put the pointer or a finger on the seek bar to see the time, the chapter and if that place is ready to play.

Under the title of the video, the links **Video**, **Article** and **Slides** change the view. The article is all the text of the video on one page: the heading of each chapter, then its paragraphs, each with the picture of its last frame below its text (the page paints the pictures when it loads, after the text). Read it to check the script, or to read faster than the narrator speaks. The slides are one picture for each paragraph, with its text in the picture: go through them with the **Previous** and **Next** buttons under the picture, the dots between them (one for each slide, grouped by chapter; click a dot to go to its slide), the arrow keys, or a swipe. On a phone the dots show only the current chapter, with the chapter numbers on each side. The switch shows each view that its theme leaves on.

The word "aula" in the controls opens the page of aula, the tool that made the video, in a new tab.

On a computer, these keys work: Space or K plays or pauses, Left and Right jump 10 seconds, F is full screen, M is mute and C is captions.

The settings button (the cog) has the speed: 1×, 1.25×, 1.5×, 1.75× or 2×. A faster speed keeps the pitch of the voice, and the page keeps your choice for the next visit. The exported MP4 is always at 1×. In the settings menu, Auto is the video's own value; the Appearance row's Auto is your browser's mode.

The list is numbered: 1., 2., 3. When a video ends, a **Next** button names the next video. Click it to watch that video: it does not start alone. A set of videos, such as a course, can have sections: each section has a heading above its videos. To change the order, ask the agent: the agent changes the list of the series.

The default narrator is aula-voice (the voice id `aula/aula`), a female British voice. Your browser speaks, in `aula web` and on the site. It starts to download the narrator (34 MB) as soon as the page opens, while the rest of the app loads. The narration is the same in both places. The page needs to be cross-origin isolated for the voices to run (in `aula web` its server takes care of that; on a site the page takes care of it on your first visit). If it cannot be isolated, the page shows an error with a Reload button instead of playing the video with a different voice.

## Ask for changes

Tell the agent what to change, in plain words. Name the place in the video: the chapter, and the sentence or the picture. For example:

> In the chapter "Insured up to a line", the cap line comes too late. Show it when the narrator says "the cap".

The agent changes the files. The page builds the video again and keeps your place, so you see the change without a reload.

## When you like the video

The work is done. You can watch it again in `aula web` at any time.

To send the video to other people, ask the agent for its video file. It is one MP4 file that plays in a browser, in chat apps and in video players. The agent needs ffmpeg on the computer to make it.

To send the video to people who will change it, send them the folder of the video: its script, its pictures' code and the kit that it uses.
