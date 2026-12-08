
import { useState, useEffect } from "react";
import axios from "axios";
import dayjs from "dayjs";

import {
  Box,
  Typography,
  Button,
  Grid,
  Paper,
  CircularProgress,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  TextField,
  IconButton,
  Checkbox,
  FormControlLabel
} from "@mui/material";

import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import CalendarMonthIcon from "@mui/icons-material/CalendarMonth";
import AddIcon from "@mui/icons-material/Add";
import CloseIcon from "@mui/icons-material/Close";
import EditIcon from "@mui/icons-material/Edit";
import DeleteIcon from "@mui/icons-material/Delete";
import DownloadIcon from "@mui/icons-material/Download";
import PictureAsPdfIcon from "@mui/icons-material/PictureAsPdf";
import HistoryIcon from "@mui/icons-material/History";
import VisibilityIcon from "@mui/icons-material/Visibility";

const API =
  process.env.REACT_APP_API_URL ||
  "https://nirmalani-payroll-production.up.railway.app";

const months = [
  "January", "February", "March", "April",
  "May", "June", "July", "August",
  "September", "October", "November", "December"
];

export default function YearPlan({ setPage }) {
  const currentYear = dayjs().year();
  const currentMonth = dayjs().month() + 1;

  const [selectedYear, setSelectedYear] = useState(currentYear);

  const [selectedMonth, setSelectedMonth] = useState(currentMonth);
  const [tasks, setTasks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [openTaskDialog, setOpenTaskDialog] = useState(false);
  const [newTasks, setNewTasks] = useState([""]);
  const [savingTask, setSavingTask] = useState(false);
  const [openEditDialog, setOpenEditDialog] = useState(false);
  const [editingTask, setEditingTask] = useState(null);
  const [editTaskText, setEditTaskText] = useState("");
  const [updatingTask, setUpdatingTask] = useState(false);
  const [generatingPDF, setGeneratingPDF] = useState(false);
  const [reports, setReports] = useState([]);
  const [loadingReports, setLoadingReports] = useState(false);

  const fetchTasks = async () => {
    try {
      setLoading(true);

      const token = localStorage.getItem("token");

      const response = await axios.get(
        `${API}/year-plan/${selectedYear}`,
        {
          headers: {
            Authorization: `Bearer ${token}`
          }
        }
      );

      setTasks(response.data.tasks || []);

    } catch (error) {
      console.error("Year Plan loading error:", error);
      alert("Unable to load Year Plan.");
    } finally {
      setLoading(false);
    }
  };

  const fetchReports = async () => {
  try {
    setLoadingReports(true);

    const token = localStorage.getItem("token");

    const response = await axios.get(
      `${API}/year-plan/${selectedYear}/reports`,
      {
        headers: {
          Authorization: `Bearer ${token}`
        }
      }
    );

    setReports(response.data.reports || []);
  } catch (error) {
    console.error(
      "Year Plan reports loading error:",
      error.response?.data || error
    );
    setReports([]);
  } finally {
    setLoadingReports(false);
  }
};

const handleGeneratePDF = async () => {
  try {
    setGeneratingPDF(true);

    const token = localStorage.getItem("token");

    const response = await axios.post(
      `${API}/year-plan/${selectedYear}/pdf`,
      {},
      {
        headers: {
          Authorization: `Bearer ${token}`
        }
      }
    );

    const downloadUrl = response.data?.report?.download_url;

    if (!downloadUrl) {
      throw new Error("PDF download URL was not returned.");
    }

    await fetchReports();

    window.open(downloadUrl, "_blank", "noopener,noreferrer");

    alert("Year Plan PDF generated successfully.");
  } catch (error) {
    console.error(
      "PDF generation error:",
      error.response?.data || error
    );

    alert(
      error.response?.data?.message ||
      "Unable to generate Year Plan PDF."
    );
  } finally {
    setGeneratingPDF(false);
  }
};

const handleAddTask = async () => {
  const validTasks = newTasks
    .map(task => task.trim())
    .filter(task => task !== "");

  if (validTasks.length === 0) {
    alert("Please enter at least one task.");
    return;
  }

  try {
    setSavingTask(true);

    const token = localStorage.getItem("token");

    await Promise.all(
      validTasks.map(task =>
        axios.post(
          `${API}/year-plan`,
          {
            plan_year: selectedYear,
            month: selectedMonth,
            task: task
          },
          {
            headers: {
              Authorization: `Bearer ${token}`
            }
          }
        )
      )
    );

    setNewTasks([""]);
    setOpenTaskDialog(false);

    await fetchTasks();

    alert("All tasks saved successfully!");

  } catch (error) {
    console.error("Add tasks error:", error.response?.data || error);
    alert("Unable to save all tasks. Please check and try again.");
  } finally {
    setSavingTask(false);
  }
};

const handleTaskCompletion = async (taskId, isCompleted) => {
  try {
    const token = localStorage.getItem("token");

    await axios.put(
      `${API}/year-plan/${taskId}/completion`,
      {
        is_completed: isCompleted
      },
      {
        headers: {
          Authorization: `Bearer ${token}`
        }
      }
    );

    await fetchTasks();

  } catch (error) {
    console.error(
      "Task completion error:",
      error.response?.data || error
    );

    alert("Unable to update task completion.");
  }
};

const handleEditTask = async () => {
  if (!editTaskText.trim()) {
    alert("Please enter a task description.");
    return;
  }

  try {
    setUpdatingTask(true);

    const token = localStorage.getItem("token");

    await axios.put(
      `${API}/year-plan/${editingTask.id}`,
      {
        task: editTaskText.trim()
      },
      {
        headers: {
          Authorization: `Bearer ${token}`
        }
      }
    );

    setOpenEditDialog(false);
    setEditingTask(null);
    setEditTaskText("");

    await fetchTasks();

  } catch (error) {
    console.error("Edit task error:", error.response?.data || error);
    alert("Unable to update task.");
  } finally {
    setUpdatingTask(false);
  }
};

const handleDeleteTask = async (taskId) => {
  const confirmed = window.confirm(
    "Are you sure you want to delete this task?"
  );

  if (!confirmed) return;

  try {
    const token = localStorage.getItem("token");

    await axios.delete(
      `${API}/year-plan/${taskId}`,
      {
        headers: {
          Authorization: `Bearer ${token}`
        }
      }
    );

    await fetchTasks();

    alert("Task deleted successfully.");

  } catch (error) {
    console.error(
      "Delete task error:",
      error.response?.data || error
    );

    alert("Unable to delete task.");
  }
};

  useEffect(() => {
    fetchTasks();
    fetchReports();
    }, [selectedYear]);

  const selectedMonthTasks = tasks.filter(
    task => Number(task.month) === selectedMonth
  );

  const completedSelectedMonthTasks = selectedMonthTasks.filter(
    task => Boolean(Number(task.is_completed))
    ).length;

  const pendingSelectedMonthTasks =
    selectedMonthTasks.length - completedSelectedMonthTasks;

  const selectedMonthProgress =
    selectedMonthTasks.length > 0
      ? (completedSelectedMonthTasks / selectedMonthTasks.length) * 100
      : 0;
    
  return (
  <>
    <Box sx={{ p: { xs: 2, md: 3 } }}>

      
    {/* HEADER */}
    <Box
    display="flex"
    justifyContent="space-between"
    alignItems="center"
    flexWrap="wrap"
    gap={2}
    mb={3}
    >
    <Box>
    <Typography
      variant="h4"
      fontWeight={800}
      sx={{ color: "#ffffff" }}
    >
      Year Plan
    </Typography>

    <Typography sx={{ color: "#cbd5e1" }}>
      Annual activity and task planning
    </Typography>

    <FormControl
      size="small"
      sx={{ mt: 2, minWidth: 150 }}
    >
      <InputLabel sx={{ color: "#cbd5e1" }}>
        Select Year
      </InputLabel>

      <Select
        value={selectedYear}
        label="Select Year"
        onChange={(e) =>
          setSelectedYear(Number(e.target.value))
        }
        sx={{
          color: "#ffffff",
          ".MuiOutlinedInput-notchedOutline": {
            borderColor: "#64748b"
          },
          ".MuiSvgIcon-root": {
            color: "#ffffff"
          }
        }}
      >
        {Array.from(
          { length: 8 },
          (_, index) => currentYear - 2 + index
        ).map(year => (
          <MenuItem key={year} value={year}>
            {year}
          </MenuItem>
        ))}
      </Select>
    </FormControl>
  </Box>

  <Box
    sx={{
        display: "flex",
        alignItems: "center",
        flexWrap: "wrap",
        columnGap: 2,
        rowGap: 1.5,
        mt: { xs: 1, md: 0 },
    }}
    >

    <Button
        variant="contained"
        startIcon={
        generatingPDF ? (
            <CircularProgress size={18} color="inherit" />
        ) : (
            <PictureAsPdfIcon />
        )
        }
        onClick={handleGeneratePDF}
        disabled={generatingPDF || loading}
        sx={{
            borderRadius: 2,
            minHeight: 44,
            px: 2.5,
            background: "#dc2626",
            "&:hover": {
                background: "#b91c1c"
        }
        }}
    >
        {generatingPDF ? "Generating PDF..." : "Generate PDF"}
    </Button>

    <Button
        variant="outlined"
        startIcon={<ArrowBackIcon />}
        onClick={() => setPage("dashboard")}
    >
        Back to Dashboard
    </Button>

    </Box>
</Box>

      
{/* MONTHS */}
<Paper
  sx={{
    p: { xs: 2, md: 3 },
    borderRadius: 3,
    mb: 3,
    background: "#1e293b",
    border: "1px solid #334155",
  }}
>
  <Box
    display="flex"
    alignItems="center"
    gap={1}
    mb={2.5}
  >
    <CalendarMonthIcon sx={{ color: "#4ade80" }} />

    <Typography variant="h6" fontWeight={700} color="#ffffff">
      Annual Plan Overview
    </Typography>
  </Box>

  <Box
    sx={{
      display: "grid",
      gridTemplateColumns: {
        xs: "repeat(2, minmax(0, 1fr))",
        sm: "repeat(3, minmax(0, 1fr))",
        md: "repeat(4, minmax(0, 1fr))",
      },
      gap: 1.5,
    }}
  >
    {months.map((month, index) => {
      const monthNumber = index + 1;

      const monthTasks = tasks.filter(
        task => Number(task.month) === monthNumber
      );

      const completedTasks = monthTasks.filter(
        task => Boolean(Number(task.is_completed))
      ).length;

      const isSelected = selectedMonth === monthNumber;

      return (
        <Button
          key={month}
          fullWidth
          onClick={() => setSelectedMonth(monthNumber)}
          sx={{
            minWidth: 0,
            minHeight: 76,
            p: 1.5,
            borderRadius: 2,
            display: "flex",
            flexDirection: "column",
            alignItems: "flex-start",
            justifyContent: "center",
            textTransform: "none",
            background: isSelected ? "#166534" : "#0f172a",
            border: isSelected
              ? "1px solid #4ade80"
              : "1px solid #334155",
            color: "#ffffff",
            "&:hover": {
              background: isSelected ? "#166534" : "#263449",
            },
          }}
        >
          <Typography fontWeight={700} fontSize="0.95rem">
            {month}
          </Typography>

          <Typography
            variant="caption"
            sx={{
              mt: 0.5,
              color: isSelected ? "#bbf7d0" : "#94a3b8",
            }}
          >
            {monthTasks.length === 0
              ? "No tasks"
              : `${completedTasks}/${monthTasks.length} completed`}
          </Typography>
        </Button>
      );
    })}
  </Box>
</Paper>

      {/* TASKS */}
      <Paper sx={{ p: 3, borderRadius: 3 }}>
       
        <Box
        display="flex"
        justifyContent="space-between"
        alignItems={{ xs: "flex-start", sm: "center" }}
        flexDirection={{ xs: "column", sm: "row" }}
        gap={2}
        mb={3}
        >
        <Box>
            <Typography
            variant="h5"
            fontWeight={800}
            sx={{ color: "#ffffff" }}
            >
            Monthly Tasks
            </Typography>

            <Typography
            variant="body2"
            sx={{ color: "#94a3b8", mt: 0.5 }}
            >
            Manage and track your monthly activities
            </Typography>
        </Box>

        <Button
            variant="contained"
            startIcon={<AddIcon />}
            onClick={() => setOpenTaskDialog(true)}
            sx={{
            background: "#16a34a",
            borderRadius: 2,
            px: 2.5,
            py: 1,
            textTransform: "none",
            fontWeight: 700,
            "&:hover": {
                background: "#15803d",
            },
            }}
        >
            Add Task
        </Button>
        </Box>

        
<Box
  sx={{
    mb: 3,
    p: 2.5,
    borderRadius: 2,
    background: "#0f172a",
    border: "1px solid #334155",
  }}
>
  <Typography
    variant="h5"
    fontWeight={800}
    sx={{ color: "#ffffff", mb: 2 }}
  >
    {months[selectedMonth - 1]} {selectedYear}
  </Typography>

  <Grid container spacing={2} sx={{ mb: 2 }}>
    <Grid item xs={6} sm={4}>
      <Typography variant="h5" fontWeight={800} color="#ffffff">
        {selectedMonthTasks.length}
      </Typography>
      <Typography variant="caption" color="#94a3b8">
        Total Tasks
      </Typography>
    </Grid>

    <Grid item xs={6} sm={4}>
      <Typography variant="h5" fontWeight={800} color="#4ade80">
        {completedSelectedMonthTasks}
      </Typography>
      <Typography variant="caption" color="#94a3b8">
        Completed
      </Typography>
    </Grid>

    <Grid item xs={6} sm={4}>
      <Typography variant="h5" fontWeight={800} color="#fbbf24">
        {pendingSelectedMonthTasks}
      </Typography>
      <Typography variant="caption" color="#94a3b8">
        Pending
      </Typography>
    </Grid>
  </Grid>

  <Box
    display="flex"
    justifyContent="space-between"
    alignItems="center"
    mb={1}
  >
    <Typography variant="body2" color="#cbd5e1">
      Monthly completion progress
    </Typography>

    <Typography variant="body2" fontWeight={700} color="#4ade80">
      {Math.round(selectedMonthProgress)}%
    </Typography>
  </Box>

  <Box
    sx={{
      height: 9,
      background: "#334155",
      borderRadius: 10,
      overflow: "hidden",
    }}
  >
    <Box
      sx={{
        width: `${selectedMonthProgress}%`,
        height: "100%",
        background: "#22c55e",
        borderRadius: 10,
        transition: "width 0.3s ease",
      }}
    />
  </Box>
</Box>

        {loading ? (
  <Box display="flex" justifyContent="center" p={4}>
    <CircularProgress />
  </Box>
) : selectedMonthTasks.length === 0 ? (
  <Typography color="text.secondary">
    No tasks have been added for this month.
  </Typography>
) : (
  <Box>
    <Typography
      variant="body2"
      sx={{ color: "#cbd5e1", mb: 2 }}
    >
      {selectedMonthTasks.length} task(s) planned for this month.
    </Typography>

    
{selectedMonthTasks.map((task, index) => {
  const isCompleted = Boolean(Number(task.is_completed));

  return (
    <Paper
      key={task.id}
      sx={{
        p: 2,
        mb: 1.5,
        borderRadius: 2,
        background: "#1e293b",
        border: "1px solid #334155",
        transition: "0.2s ease",
        "&:hover": {
          borderColor: "#64748b",
        },
      }}
    >
      <Box
        display="flex"
        alignItems="flex-start"
        gap={1.5}
      >
        <Checkbox
          checked={isCompleted}
          onChange={(e) =>
            handleTaskCompletion(task.id, e.target.checked)
          }
          sx={{
            p: 0.5,
            color: "#94a3b8",
            "&.Mui-checked": {
              color: "#22c55e",
            },
          }}
        />

        <Box flex={1} minWidth={0}>
          <Typography
            sx={{
              color: isCompleted ? "#94a3b8" : "#ffffff",
              fontWeight: 600,
              fontSize: "0.95rem",
              lineHeight: 1.6,
              textDecoration: isCompleted ? "line-through" : "none",
              overflowWrap: "anywhere",
            }}
          >
            {index + 1}. {task.task}
          </Typography>

          <Typography
            variant="caption"
            sx={{
              color: isCompleted ? "#4ade80" : "#fbbf24",
              display: "block",
              mt: 0.5,
            }}
          >
            {isCompleted ? "Completed" : "Pending"}
          </Typography>
        </Box>

        <Box display="flex" gap={0.5} flexShrink={0}>
          <IconButton
            size="small"
            aria-label="Edit task"
            sx={{ color: "#60a5fa" }}
            onClick={() => {
              setEditingTask(task);
              setEditTaskText(task.task);
              setOpenEditDialog(true);
            }}
          >
            <EditIcon fontSize="small" />
          </IconButton>

          <IconButton
            size="small"
            aria-label="Delete task"
            sx={{ color: "#f87171" }}
            onClick={() => handleDeleteTask(task.id)}
          >
            <DeleteIcon fontSize="small" />
          </IconButton>
        </Box>
      </Box>
    </Paper>
  );
})}
  </Box>
)}
</Paper>

    </Box>

    {/* ADD TASK DIALOG */}
    <Dialog
      open={openTaskDialog}
      onClose={() => setOpenTaskDialog(false)}
      fullWidth
      maxWidth="sm"
    >
      <DialogTitle>
        Add Task – {months[selectedMonth - 1]} {selectedYear}

        <IconButton
          onClick={() => setOpenTaskDialog(false)}
          sx={{ position: "absolute", right: 8, top: 8 }}
        >
          <CloseIcon />
        </IconButton>
      </DialogTitle>

      <DialogContent>
        {newTasks.map((task, index) => (
            <Box
            key={index}
            display="flex"
            alignItems="center"
            gap={1}
            mb={2}
            >
            <TextField
                fullWidth
                label={`Task ${index + 1}`}
                placeholder="Enter task description..."
                value={task}
                onChange={(e) => {
                const updatedTasks = [...newTasks];
                updatedTasks[index] = e.target.value;
                setNewTasks(updatedTasks);
                }}
            />

            {newTasks.length > 1 && (
                <IconButton
                color="error"
                onClick={() => {
                    setNewTasks(
                    newTasks.filter((_, i) => i !== index)
                    );
                }}
                >
                <CloseIcon />
                </IconButton>
            )}
            </Box>
        ))}

        <Button
            startIcon={<AddIcon />}
            onClick={() => setNewTasks([...newTasks, ""])}
            sx={{ mt: 1 }}
        >
            Add Another Task
        </Button>
        </DialogContent>

      <DialogActions sx={{ p: 2 }}>
        <Button
          onClick={() => setOpenTaskDialog(false)}
          color="inherit"
        >
          Cancel
        </Button>

        <Button
            variant="contained"
            onClick={handleAddTask}
            disabled={
                savingTask ||
                !newTasks.some(task => task.trim() !== "")
            }
            >
            {savingTask ? "Saving..." : "Save All Tasks"}
            </Button>
      </DialogActions>
     </Dialog>

     {/* EDIT TASK DIALOG */}
    <Dialog
    open={openEditDialog}
    onClose={() => setOpenEditDialog(false)}
    fullWidth
    maxWidth="sm"
    >
    <DialogTitle>
        Edit Task

        <IconButton
        onClick={() => setOpenEditDialog(false)}
        sx={{ position: "absolute", right: 8, top: 8 }}
        >
        <CloseIcon />
        </IconButton>
    </DialogTitle>

    <DialogContent>
        <TextField
        autoFocus
        fullWidth
        multiline
        minRows={3}
        label="Task Description"
        placeholder="Enter task description..."
        value={editTaskText}
        onChange={(e) => setEditTaskText(e.target.value)}
        sx={{ mt: 1 }}
        />
    </DialogContent>

    <DialogActions sx={{ p: 2 }}>
        <Button
        onClick={() => setOpenEditDialog(false)}
        color="inherit"
        >
        Cancel
        </Button>

        <Button
        variant="contained"
        onClick={handleEditTask}
        disabled={updatingTask || !editTaskText.trim()}
        >
        {updatingTask ? "Updating..." : "Update Task"}
        </Button>
    </DialogActions>
    </Dialog>
  </>
  );
}
