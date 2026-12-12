"""Read the registered task's next trigger in local wall-clock time."""
import win32com.client

schedule = win32com.client.Dispatch("Schedule.Service")
schedule.Connect()
task = schedule.GetFolder("\\").GetTask("Hertzline Mainnet Executor")
if task.Enabled:
    print(int(task.NextRunTime.replace(tzinfo=None).timestamp() * 1000))
