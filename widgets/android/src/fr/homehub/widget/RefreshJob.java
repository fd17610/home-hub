package fr.homehub.widget;

import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;

/** Secours : une mise à jour toutes les 15 minutes, si un réveil s'est perdu. */
public class RefreshJob extends JobService {
    static void schedule(Context c) {
        JobScheduler s = c.getSystemService(JobScheduler.class);
        if (s.getPendingJob(1) == null) s.schedule(new JobInfo.Builder(1, new ComponentName(c, RefreshJob.class))
            .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setPeriodic(15 * 60_000).build());
    }

    static void cancel(Context c) { c.getSystemService(JobScheduler.class).cancel(1); }

    @Override public boolean onStartJob(final JobParameters p) {
        final Config conf = Config.load(this);
        if (conf == null) return false;
        new Thread(new Runnable() {
            @Override public void run() {
                try { Feed.fetch(getApplicationContext(), conf); } catch (Exception e) { /* prochaine fois */ }
                jobFinished(p, false);
            }
        }).start();
        return true;
    }

    @Override public boolean onStopJob(JobParameters p) { return false; }
}
