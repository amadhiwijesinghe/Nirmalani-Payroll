import { useState, useEffect } from "react";
import axios from "axios";
import dayjs from "dayjs";
import MobilePage from "../components/mobile/MobilePage";
import MobileHeader from "../components/mobile/MobileHeader";
import ResponsiveCard from "../components/mobile/ResponsiveCard";
import MobileButton from "../components/mobile/MobileButton";
import MobileInput from "../components/mobile/MobileInput";
import { useMediaQuery } from "@mui/material";
import {
  Alert,
  Snackbar,
  Box,
  Paper,
  Typography,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  Button,
  Stack,
  Table,
  TableHead,
  TableRow,
  TableCell,
  TableBody,
  TableContainer,

  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,

  TextField,
  Switch,
  FormControlLabel

} from "@mui/material";
import printAttendanceRegister from "../utils/printAttendanceRegister";

const API = process.env.REACT_APP_API_URL || "https://nirmalani-payroll-production.up.railway.app";

export default function AttendanceRegister({ plantation }) {

  const currentYear = new Date().getFullYear();

  const [month, setMonth] = useState(new Date().getMonth() + 1);
  const [year, setYear] = useState(currentYear);
  const [workers, setWorkers] = useState([]);
  const [search, setSearch] = useState("");
  const [attendance, setAttendance] = useState({});
  const [workCategories, setWorkCategories] = useState({});

  const daysInMonth = dayjs(`${year}-${month}-01`).daysInMonth();

  const today = dayjs();
  const [isEditing, setIsEditing] = useState(true);
  const [isFinalized, setIsFinalized] = useState(false);
  // Confirmation Dialog
  const [confirmDialogOpen, setConfirmDialogOpen] = useState(false);
  const [confirmAction, setConfirmAction] = useState("");
  const [hasExistingAttendance, setHasExistingAttendance] = useState(false);
  // Success / Failure Notifications
const [notification, setNotification] = useState({
    open: false,
    message: "",
    severity: "success"
});

const showNotification = (message, severity = "success") => {
    setNotification({
        open: true,
        message,
        severity
    });
};
  const [workerType, setWorkerType] = useState("all");
  const [selectedDay, setSelectedDay] = useState(dayjs().date());
  const [rubberDialogOpen, setRubberDialogOpen] = useState(false);
  const [selectedWorker, setSelectedWorker] = useState(null);
  const [selectedDate, setSelectedDate] = useState("");
  const [machineDialogOpen, setMachineDialogOpen] = useState(false);

  const [machineAttendance, setMachineAttendance] = useState({
    oil_cans: "",
    tanks: 0,
    rate: 1000,
    total: 0
});

  const [machineAttendanceData, setMachineAttendanceData] = useState({});

  const [rubberAttendance, setRubberAttendance] = useState({
    attendance_value:1,
    liter:"",
    drc:"",
    kg:""

  });

  useEffect(()=>{

      loadWorkers();

      loadAttendance();

      loadStatus();

  },[
      plantation,
      month,
      year
  ]);

// Load Workers
  const loadWorkers = async () => {

    try {

        const res = await axios.get(
            `${API}/attendance-register/workers`,
            {
                params: {
                    plantation
                }
            }
        );

        console.log(res.data);

        setWorkers(res.data);

    } catch (err) {

        console.log(err);

    }

};


// Load Attendance
const loadAttendance = async () => {

    let existingRecordsFound = false;

    // Clear previous month's/plantation's displayed data
    setAttendance({});
    setWorkCategories({});
    setMachineAttendanceData({});

    // 1. LOAD PLANTATION AND CASUAL ATTENDANCE
    try {

        const res = await axios.get(
            `${API}/attendance-register`,
            {
                params: {
                    plantation,
                    month,
                    year
                }
            }
        );

        if (Array.isArray(res.data) && res.data.length > 0) {
            existingRecordsFound = true;
        }

        const normalAttendance = {};

        res.data.forEach(row => {

            const date = dayjs(row.attendance_date)
                .format("YYYY-MM-DD");

            const key =
                `${row.worker_type}-${row.worker_id}-${date}`;

            normalAttendance[key] =
                Number(row.attendance_value) || 0;

            if (["plantation", "casual"].includes(row.worker_type)) {
                setWorkCategories(prev => ({
                    ...prev,
                    [key]: row.work_category || "tea_plucking"
                }));
            }

        });

        setAttendance(prev => ({
            ...prev,
            ...normalAttendance
        }));

    } catch (err) {

        console.error(
            "Plantation/Casual Attendance Loading Error:",
            err.response?.data || err
        );

    }

    // 2. LOAD RUBBER TAPPER ATTENDANCE
    try {

        const rubberRes = await axios.get(
            `${API}/rubber-attendance-calendar`,
            {
                params: {
                    plantation,
                    month,
                    year
                }
            }
        );

        if (Array.isArray(rubberRes.data) && rubberRes.data.length > 0) {
            existingRecordsFound = true;
        }

        const rubberAttendance = {};

        rubberRes.data.forEach(row => {

            const date = dayjs(row.attendance_date)
                .format("YYYY-MM-DD");

            const key =
                `rubber-${row.worker_id}-${date}`;

            rubberAttendance[key] =
                Number(row.attendance_value) || 0;

        });

        setAttendance(prev => ({
            ...prev,
            ...rubberAttendance
        }));

    } catch (err) {

        console.error(
            "Rubber Attendance Loading Error:",
            err.response?.data || err
        );

    }

    // 3. LOAD MACHINE LABOUR ATTENDANCE
    try {

        const machineRes = await axios.get(
            `${API}/machine-labour-attendance`,
            {
                params: {
                    plantation,
                    month,
                    year
                }
            }
        );

        if (Array.isArray(machineRes.data) && machineRes.data.length > 0) {
            existingRecordsFound = true;
        }

        const machineObject = {};

        machineRes.data.forEach(row => {

            const date = dayjs(row.attendance_date)
                .format("YYYY-MM-DD");

            const key =
                `machine-${row.worker_id}-${date}`;

            machineObject[key] = {
                litres_supplied:
                    row.litres_supplied === null ||
                    row.litres_supplied === undefined
                        ? null
                        : Number(row.litres_supplied),

                oil_cans: Number(row.oil_cans) || 0,
                tanks: Number(row.tanks) || 0,
                rate: Number(row.rate) || 1000,
                total: Number(row.total) || 0
            };

        });

        setMachineAttendanceData(machineObject);

    } catch (err) {

        console.error(
            "Machine Labour Attendance Loading Error:",
            err.response?.data || err
        );

    }

    setHasExistingAttendance(existingRecordsFound);
};


// Toggle Attendance 
const toggleAttendance = (worker, day) => {

    const date = dayjs(
        `${year}-${String(month).padStart(2,"0")}-${String(day).padStart(2,"0")}`
    ).format("YYYY-MM-DD");

    const key =
        `${worker.worker_type}-${worker.worker_id}-${date}`;

    const currentDate = dayjs(date);
    const isSunday = currentDate.day() === 0;

    setAttendance(prev => {

        const value = prev[key] || 0;

        let newValue = 0;

        if (isSunday) {

            // Sunday:
            // Empty -> 1.5 -> Empty

            newValue =
                value === 0 ? 1.5 : 0;

        } else {

            // Weekdays:
            // Empty -> Full -> Half -> Empty

            if (value === 0)
                newValue = 1;

            else if (value === 1)
                newValue = 0.5;

            else
                newValue = 0;

        }

        return {

            ...prev,

            [key]: newValue

        };

    });

};

  const setAttendanceValue = (worker, day, newValue) => {

    const date = dayjs(
        `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`
    ).format("YYYY-MM-DD");

    const key =
        worker.worker_type === "rubber"
            ? `rubber-${worker.worker_id}-${date}`
            : `${worker.worker_type}-${worker.worker_id}-${date}`;

    setAttendance(prev => ({
        ...prev,
        [key]: newValue
    }));

};

const setWorkCategory = (worker, day, category) => {

    const date = dayjs(
        `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`
    ).format("YYYY-MM-DD");

    const key = `${worker.worker_type}-${worker.worker_id}-${date}`;

    setWorkCategories(prev => ({
        ...prev,
        [key]: category
    }));

};

// Open Dialog Boox for Rubber Tappers 
const openRubberDialog = (worker, date) => {

    setSelectedWorker(worker);

    setSelectedDate(date);

    setRubberAttendance({
        attendance_value: dayjs(date).day() === 0 ? 1.5 : 1,
        liter: "",
        drc: "",
        kg: ""
    });

    setRubberDialogOpen(true);

};

// ===============================
// OPEN MACHINE LABOUR DIALOG
// ===============================

const openMachineDialog = (worker, date) => {

    const key =
        `machine-${worker.worker_id}-${date}`;

    const existing =
        machineAttendanceData[key];

    // Protect historical records from being overwritten
    if (
        existing &&
        (
            existing.litres_supplied === null ||
            existing.litres_supplied === undefined
        )
    ) {
        alert(
            "This is a historical Machine Labour record using the previous calculation. " +
            "It cannot be edited using the new litres-based calculation."
        );
        return;
    }

    setSelectedWorker(worker);
    setSelectedDate(date);

    if (existing) {

        setMachineAttendance({
            oil_cans: String(existing.litres_supplied),
            tanks: Number(existing.tanks) || 0,
            rate: 1000,
            total: Number(existing.total) || 0
        });

    } else {

        setMachineAttendance({
            oil_cans: "",
            tanks: 0,
            rate: 1000,
            total: 0
        });

    }

    setMachineDialogOpen(true);

};

// KG auto calculation
const calculateKG = (liter, drc) => {

    const l = Number(liter || 0);
    const d = Number(drc || 0);

    return (l * d).toFixed(2);

};


const executeSaveAttendance = async () => {
    try {
        const attendanceData = [];

        Object.entries(attendance).forEach(([key, value]) => {
            const parts = key.split("-");

            // Rubber attendance is saved separately.
            if (parts[0] === "rubber") {
                return;
            }

            attendanceData.push({
                worker_type: parts[0],
                worker_id: Number(parts[1]),
                attendance_date: `${parts[2]}-${parts[3]}-${parts[4]}`,
                plantation,
                attendance_value: value,
                is_present: value > 0 ? 1 : 0,
                work_category:
                    ["plantation", "casual"].includes(parts[0])
                        ? workCategories[key] || "tea_plucking"
                        : "tea_plucking"
            });
        });

        if (attendanceData.length > 0) {
            await axios.post(
                `${API}/attendance-register`,
                attendanceData
            );
        }

        setIsEditing(false);
        setHasExistingAttendance(true);
        showNotification("Attendance saved successfully.", "success");

    } catch (err) {
        console.error(
            "Attendance Save Error:",
            err.response?.data || err
        );

        showNotification("Failed to save attendance. Please try again.", "error");
    }
};

const saveAttendance = () => {
    setConfirmAction(hasExistingAttendance ? "update" : "save");
    setConfirmDialogOpen(true);
};

// Save Rubber Attendance
const executeSaveRubberAttendance = async () => {

    try {

        await axios.post(
            `${API}/rubber-attendance-register`,
            {
                worker_id: selectedWorker.worker_id,
                plantation,
                attendance_date: selectedDate,
                attendance_value: rubberAttendance.attendance_value,
                liter: rubberAttendance.liter,
                drc: rubberAttendance.drc,
                kg: rubberAttendance.kg,
                allowance: rubberAttendance.allowance
            }
        );
        await loadAttendance();

        setRubberDialogOpen(false);

        showNotification("Rubber Tapper attendance saved successfully.", "success");

    } catch (err) {

        console.log(err);

        showNotification(
            err.response?.data?.message || "Failed to save Rubber Tapper attendance.",
            "error"
        );

    }

};

const saveRubberAttendance = () => {
    setConfirmAction("rubber");
    setConfirmDialogOpen(true);
};

// ===============================
// SAVE MACHINE LABOUR ATTENDANCE
// ===============================

const executeSaveMachineAttendance = async () => {

    if (!selectedWorker) {
        return;
    }

const litres =
    Number(machineAttendance.oil_cans) || 0;

if (litres <= 0) {
    showNotification("Please enter the litres supplied.", "warning");
    return;
}

// 1 can = 1.25 litres
const cans = litres / 1.25;

// Rs. 1,000 per can
const rate = 1000;

// Total payment
const total = cans * rate;

    try {

        await axios.post(
            `${API}/machine-labour-attendance`,
            {
                worker_id:
                    selectedWorker.worker_id,
                plantation,
                attendance_date:
                    selectedDate,
                litres_supplied: litres
            }
        );

        // Close dialog
        setMachineDialogOpen(false);

        // Reset values
        setMachineAttendance({
            oil_cans: "",
            tanks: 0,
            rate: 1000,
            total: 0
        });

        // Reload attendance data
        await loadAttendance();

        showNotification(
            `Machine Labour attendance saved successfully. Litres: ${litres} L | Cans: ${cans.toFixed(2)} | Payment: Rs. ${total.toLocaleString()}`,
            "success"
        );

    } catch (error) {

        console.error(
            "Machine Labour Attendance Save Error:",
            error.response?.data || error
        );

        showNotification("Failed to save Machine Labour attendance.", "error");

    }

};

const saveMachineAttendance = () => {
    setConfirmAction("machine");
    setConfirmDialogOpen(true);
};

// Load Attendance
const loadStatus = async () => {

    try{

        const res = await axios.get(
            `${API}/attendance-register/status`,
            {
                params:{
                    plantation,
                    month,
                    year
                }
            }
        );

        setIsFinalized(res.data.is_finalized === 1);

    }catch(err){

        console.log(err);

    }

};

// Finalize Attendance Function
const executeFinalizeAttendance = async () => {

    try {

        await axios.post(
            `${API}/attendance-register/finalize`,
            {
                plantation,
                month,
                year
            }
        );

        setIsFinalized(true);
        setIsEditing(false);

        showNotification("Attendance finalized successfully.", "success");

    } catch (err) {

        console.log(err);
        showNotification("Failed to finalize attendance. Please try again.", "error");

    }

};

const finalizeAttendance = () => {
    setConfirmAction("finalize");
    setConfirmDialogOpen(true);
};

const handleConfirmAction = async () => {
    setConfirmDialogOpen(false);

    if (confirmAction === "save" || confirmAction === "update") {
        await executeSaveAttendance();
    } else if (confirmAction === "finalize") {
        await executeFinalizeAttendance();
    }
    else if (confirmAction === "rubber") {
        await executeSaveRubberAttendance();
    }
    else if (confirmAction === "machine") {
        await executeSaveMachineAttendance();
    }

    setConfirmAction("");
};

// Filtered Workers
const filteredWorkers = workers.filter((worker) => {

    const matchesType =
        workerType === "all" ||
        worker.worker_type === workerType;

    const matchesSearch =
        worker.name
            .toLowerCase()
            .includes(search.toLowerCase()) ||

        String(worker.epf_no || "")
            .includes(search);

    return matchesType && matchesSearch;

});
const isMobile = useMediaQuery("(max-width:900px)");

  return (

    <MobilePage>   

      <MobileHeader
        title="📅 Attendance Register"
        subtitle="Manage daily worker attendance"
      />
      <ResponsiveCard>

      <Stack
        direction={{
            xs: "column",
            md: "row",
        }}
        spacing={2}
        alignItems={{
            xs: "stretch",
            md: "center",
        }}
    >

        <FormControl
            sx={{
                minWidth: {
                    xs: "100%",
                    md: 160,
                },
            }}
        >
          <InputLabel>Month</InputLabel>

          <Select
            value={month}
            label="Month"
            onChange={(e) => setMonth(e.target.value)}
          >

            {[
              "January",
              "February",
              "March",
              "April",
              "May",
              "June",
              "July",
              "August",
              "September",
              "October",
              "November",
              "December"
            ].map((m, i) => (

              <MenuItem
                key={i}
                value={i + 1}
              >
                {m}
              </MenuItem>

            ))}

          </Select>

        </FormControl>

        <FormControl
            sx={{
                minWidth: {
                    xs: "100%",
                    md: 220,
                },
            }}
        >
          <InputLabel>Year</InputLabel>

          <Select
            value={year}
            label="Year"
            onChange={(e) => setYear(e.target.value)}
          >

            {Array.from(
              { length: 15 },
              (_, i) => currentYear - 5 + i
            ).map(y => (

              <MenuItem
                key={y}
                value={y}
              >
                {y}
              </MenuItem>

            ))}

          </Select>

        </FormControl>

        <FormControl sx={{ minWidth: 220 }}>
          <InputLabel>Worker Type</InputLabel>

          <Select
              value={workerType}
              label="Worker Type"
              onChange={(e) => setWorkerType(e.target.value)}
          >
              <MenuItem value="all">
                All Workers
              </MenuItem>

            <MenuItem value="plantation">
                Plantation Workers
            </MenuItem>

            <MenuItem value="rubber">
                Rubber Tappers
            </MenuItem>

            <MenuItem value="casual">
                Casual Workers
            </MenuItem>

            <MenuItem value="machine">
                Machine Labour
            </MenuItem>

          </Select>

      </FormControl>

      <MobileButton
        color="primary"
        onClick={saveAttendance}
        disabled={!isEditing || isFinalized}
        fullWidth={isMobile}
      >
        Save
      </MobileButton>

      <MobileButton
        color="warning"
        onClick={() => setIsEditing(true)}
        disabled={isEditing || isFinalized}
        fullWidth={isMobile}
      >
        Edit
      </MobileButton>

      <MobileButton
        color="danger"
        onClick={finalizeAttendance}
        disabled={isFinalized}
        fullWidth={isMobile}
        >
        Finalize
      </MobileButton>

      <MobileButton
        color="secondary"
        fullWidth={isMobile}
        onClick={() =>
            printAttendanceRegister({
            workers: filteredWorkers,
            attendance,
            month,
            year,
            plantation,
            workerType,
            daysInMonth,
            })
        }
        >
        Print
      </MobileButton>

      </Stack>
      </ResponsiveCard>

      {!isMobile && (

        <ResponsiveCard sx={{ p: 2 }}>

        <Box
            sx={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                mb: 2,
                flexWrap: "wrap",
                gap: 2,
            }}
            >
            <Typography
                sx={{
                fontWeight: 700,
                color: isFinalized
                    ? "#ef4444"
                    : isEditing
                    ? "#22c55e"
                    : "#f59e0b",
                }}
            >
                {isFinalized
                ? "🔒 Attendance Finalized"
                : isEditing
                ? "🟢 Editing Mode"
                : "🟡 Saved (Read Only)"}
            </Typography>

            <Typography
                sx={{
                color: "#94a3b8",
                fontWeight: 600,
                }}
            >
                {dayjs(`${year}-${month}-01`).format("MMMM YYYY")}
            </Typography>
            </Box>

        <TableContainer
            sx={{
            overflowX: "auto",
            overflowY: "auto",
            maxHeight: "70vh"
            }}
        >
        <Table
          stickyHeader
          sx={{
              tableLayout: "fixed",
              minWidth: `${360 + (daysInMonth * 60)}px`,
              borderCollapse: "separate",
              borderSpacing: 0
          }}
      >

          <TableHead>

            <TableRow>
              <TableCell
                sx={{
                    position: "sticky",
                    left: 0,
                    width: 100,
                    minWidth: 100,
                    maxWidth: 100,

                    zIndex: 50,

                    backgroundColor: "#1e293b",
                    color: "#fff",

                    borderRight: "2px solid #555"
                }}
            >
                EPF
            </TableCell>

            <TableCell
              sx={{
                  position: "sticky",

                  left: 130,

                  width: 260,
                  minWidth: 260,
                  maxWidth: 260,

                  zIndex: 49,

                  backgroundColor: "#1e293b",
                  color: "#fff",

                  borderRight: "2px solid #555"
              }}
          >
              Name
          </TableCell>

              {Array.from({ length: daysInMonth }, (_, i) => {

                const isToday =
                    today.year() === year &&
                    today.month() + 1 === month &&
                    today.date() === i + 1;

                const currentDate = dayjs(
                  `${year}-${String(month).padStart(2, "0")}-${String(i + 1).padStart(2, "0")}`
              );

              const isSaturday = currentDate.day() === 6;
              const isSunday = currentDate.day() === 0;

                return (

                    <TableCell
                      key={i}
                      align="center"
                      sx={{
                          width: 60,
                          minWidth: 60,
                          maxWidth: 60,
                          padding: "4px",
                          backgroundColor:
                            isToday
                                ? "#1976d2"                // Today (Blue)
                                : isSunday
                                ? "#7f1d1d"                // Sunday (Dark Red)
                                : isSaturday
                                ? "#92400e"                // Saturday (Brown/Gold)
                                : "#1e293b", 
                          color: "#fff",
                          fontWeight: "bold",
                          border: "1px solid rgba(255,255,255,0.1)"
                      }}
                  >
                       <Box>

                        <Typography
                            variant="caption"
                            sx={{
                                display: "block",
                                fontSize: 10
                            }}
                        >
                            {currentDate.format("ddd")}
                        </Typography>

                        <Typography
                            fontWeight="bold"
                        >
                            {i + 1}
                        </Typography>

                    </Box>
                    </TableCell>

                );

            })}

            <TableCell
              align="center"
              sx={{
                width: 90,
                minWidth: 90,
                backgroundColor: "#1e293b",
                color: "#fff",
                fontWeight: "bold"
              }}
            >
              Total
            </TableCell>

            </TableRow>
            

          </TableHead>

          <TableBody>

            {filteredWorkers.map((worker) => {

              const totalPresent =
    worker.worker_type === "machine"

        ? Array.from(
            { length: daysInMonth },
            (_, i) => {

                const date = dayjs(
                    `${year}-${String(month).padStart(2, "0")}-${String(i + 1).padStart(2, "0")}`
                ).format("YYYY-MM-DD");

                const key =
                    `machine-${worker.worker_id}-${date}`;

                return Number(
                    machineAttendanceData[key]?.total || 0
                );

            }
        ).reduce(
            (sum, value) => sum + value,
            0
        )

        : Array.from(
            { length: daysInMonth },
            (_, i) => {

                const date = dayjs(
                    `${year}-${String(month).padStart(2, "0")}-${String(i + 1).padStart(2, "0")}`
                ).format("YYYY-MM-DD");

                return Number(
                    attendance[
                        `${worker.worker_type}-${worker.worker_id}-${date}`
                    ] || 0
                );

            }
        ).reduce(
            (sum, value) => sum + value,
            0
        );

              return (

            <TableRow
                key={`${worker.worker_type}-${worker.worker_id}`}
            >

            <TableCell
              sx={{
                position: "sticky",
                left: 0,
                width: 100,
                minWidth: 100,
                maxWidth: 100,
                backgroundColor: "#202020",
                zIndex: 20,
                borderRight: "2px solid #555"
            }}
          >
              {worker.epf_no || "-"}
          </TableCell>

          <TableCell
            sx={{
              position: "sticky",
              left: 130,
              width: 260,
              minWidth: 260,
              backgroundColor: "#202020",
              zIndex: 19,
              borderRight: "2px solid #555",
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis",
              boxShadow: "6px 0 10px rgba(0,0,0,0.35)"
            }}
          >
            {worker.name}
          </TableCell>

            {Array.from({ length: daysInMonth }, (_, i) => {

                const date = dayjs(
                    `${year}-${String(month).padStart(2, "0")}-${String(i + 1).padStart(2, "0")}`
                ).format("YYYY-MM-DD");

                const attendanceKey =
                    worker.worker_type === "rubber"
                        ? `rubber-${worker.worker_id}-${date}`
                        : `${worker.worker_type}-${worker.worker_id}-${date}`;

                const currentDate = dayjs(date);

                const isSaturday = currentDate.day() === 6;
                const isSunday = currentDate.day() === 0;
                const isFuture = currentDate.isAfter(dayjs(), "day");
                const value = attendance[attendanceKey] || 0;

                const machineData =
                    worker.worker_type === "machine"
                        ? machineAttendanceData[attendanceKey]
                        : null;

                return (

                    <TableCell
                        key={i}
                        align="center"
                        onClick={() => {

                            if (!isEditing) return;
                            if (isFinalized) return;
                            if (isFuture) return;

                            if (worker.worker_type === "rubber") {

                                openRubberDialog(worker, date);

                            } else if (worker.worker_type === "machine") {

                                openMachineDialog(worker, date);

                            } else {

                                toggleAttendance(worker, i + 1);

                            }

                        }}
                        sx={{
                          width: 60,
                          minWidth: 60,
                          maxWidth: 60,
                          padding: "4px",
                          backgroundColor:
                            isSunday
                                ? "rgba(255,0,0,0.08)"
                                : isSaturday
                                ? "rgba(255,193,7,0.08)"
                                : "inherit",
                          cursor: !isEditing
                            ? "default"
                            : isFuture
                            ? "not-allowed"
                            : "pointer",
                          opacity: isFuture ? 0.5 : 1,
                          border: "1px solid rgba(255,255,255,0.08)",
                          zIndex: 1,
                      }}
                    >

                       {worker.worker_type === "machine" ? (

                            machineData && (

                                <Box
                                    sx={{
                                        minWidth: 52,
                                        minHeight: 42,
                                        bgcolor: "#3b82f6",
                                        borderRadius: "6px",
                                        display: "flex",
                                        flexDirection: "column",
                                        justifyContent: "center",
                                        alignItems: "center",
                                        margin: "auto",
                                        color: "#fff",
                                        fontWeight: "bold",
                                        fontSize: 11,
                                        lineHeight: 1.2,
                                        px: 0.5
                                    }}
                                >
                                    <div>
                                        {machineData.litres_supplied !== null &&
                                        machineData.litres_supplied !== undefined
                                            ? `${Number(machineData.tanks).toFixed(2)} Cans`
                                            : `${machineData.tanks}T`}
                                    </div>
                                    <div>
                                        Rs. {Number(machineData.total || 0).toLocaleString()}
                                    </div>
                                </Box>

                            )

                        ) : (

                            value > 0 && (

                                <Box
                                    sx={{
                                        width: 22,
                                        height: 22,
                                        bgcolor:
                                            value === 1.5
                                                ? "#ff9800"
                                                : value === 0.5
                                                ? "#2196f3"
                                                : "#4CAF50",

                                        borderRadius: "6px",

                                        display: "flex",
                                        justifyContent: "center",
                                        alignItems: "center",

                                        margin: "auto",

                                        color: "#fff",
                                        fontWeight: "bold",
                                        fontSize: 12
                                    }}
                                >

                                    {value === 1
                                        ? "✓"
                                        : value === 0.5
                                        ? "½"
                                        : "1½"}

                                </Box>

                                                        )

                        )}

                        {["plantation", "casual"].includes(worker.worker_type) && value > 0 && (
                            <Box
                                onClick={(e) => e.stopPropagation()}
                                sx={{
                                    display: "flex",
                                    flexDirection: "column",
                                    alignItems: "center",
                                    mt: 0.5
                                }}
                            >
                                <Typography
                                    variant="caption"
                                    sx={{ fontSize: 9, lineHeight: 1 }}
                                >
                                    {workCategories[attendanceKey] === "casual_work"
                                        ? "Casual"
                                        : "Tea"}
                                </Typography>

                                <Switch
                                    size="small"
                                    checked={workCategories[attendanceKey] === "casual_work"}
                                    disabled={!isEditing || isFinalized || isFuture}
                                    onChange={(e) =>
                                        setWorkCategory(
                                            worker,
                                            i + 1,
                                            e.target.checked ? "casual_work" : "tea_plucking"
                                        )
                                    }
                                    sx={{
                                        transform: "scale(0.75)",
                                        my: -0.5
                                    }}
                                />
                            </Box>
                        )}

                    </TableCell>

                    

                );

            })}
            <TableCell
                align="center"
                sx={{
                    fontWeight: "bold",
                    whiteSpace: "nowrap"
                }}
            >
                {worker.worker_type === "machine"
                    ? `Rs. ${Number(totalPresent).toLocaleString()}`
                    : totalPresent}
            </TableCell>

            </TableRow>

              );

})}

            </TableBody>

        </Table>
        </TableContainer>
      </ResponsiveCard>
      )}

      {isMobile && (

        <ResponsiveCard>

            <Stack
                direction="row"
                justifyContent="space-between"
                alignItems="center"
                sx={{ mb: 2 }}
            >
                <MobileButton
                    color="secondary"
                    fullWidth={false}
                    onClick={() =>
                        setSelectedDay((d) => Math.max(1, d - 1))
                    }
                >
                    ◀
                </MobileButton>

                <Typography fontWeight="bold">
                    {dayjs(
                        `${year}-${String(month).padStart(2, "0")}-${String(selectedDay).padStart(2, "0")}`
                    ).format("DD MMM YYYY")}
                </Typography>

                <MobileButton
                    color="secondary"
                    fullWidth={false}
                    onClick={() =>
                        setSelectedDay((d) =>
                            Math.min(daysInMonth, d + 1)
                        )
                    }
                >
                    ▶
                </MobileButton>
            </Stack>

            <MobileInput
                label="Search Worker"
                placeholder="Search by Name or EPF"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                sx={{ mb: 2 }}
            />

            <Typography
                sx={{
                    mb: 2,
                    fontWeight: 700,
                    color:
                        isFinalized
                            ? "#ef4444"
                            : isEditing
                            ? "#22c55e"
                            : "#f59e0b"
                }}
            >
                {isFinalized
                    ? "🔒 Attendance Finalized"
                    : isEditing
                    ? "🟢 Editing Mode"
                    : "🟡 Saved (Read Only)"}
            </Typography>

            {filteredWorkers.map((worker) => {

                const date = dayjs(
                    `${year}-${String(month).padStart(2, "0")}-${String(selectedDay).padStart(2, "0")}`
                ).format("YYYY-MM-DD");

                const attendanceKey =
                    worker.worker_type === "rubber"
                        ? `rubber-${worker.worker_id}-${date}`
                        : `${worker.worker_type}-${worker.worker_id}-${date}`;

                const currentDate = dayjs(date);

                const isSaturday = currentDate.day() === 6;
                const isSunday = currentDate.day() === 0;
                const isFuture = currentDate.isAfter(dayjs(), "day");

                const value = attendance[attendanceKey] || 0;

                const machineData =
                    worker.worker_type === "machine"
                        ? machineAttendanceData[attendanceKey]
                        : null;

                return (

                    <ResponsiveCard
                        key={`${worker.worker_type}-${worker.worker_id}`}
                        sx={{ mb: 2 }}
                    >

                        <Typography fontWeight="bold">
                            {worker.name}
                        </Typography>

                        <Typography
                            variant="body2"
                            color="text.secondary"
                        >
                            EPF : {worker.epf_no || "-"}
                        </Typography>

                        <Typography
                            variant="caption"
                            color="text.secondary"
                        >
                            {worker.worker_type === "plantation"
                                ? "🌱 Plantation Worker"
                                : worker.worker_type === "rubber"
                                ? "🌳 Rubber Tapper"
                                : worker.worker_type === "machine"
                                ? "🚜 Machine Labour"
                                : "👷 Casual Worker"}
                        </Typography>

                        <Typography
                            sx={{
                                mt: 1,
                                fontWeight: "bold",
                                color:
                                    worker.worker_type === "machine"
                                        ? "#3b82f6"
                                        : value === 1
                                        ? "#22c55e"
                                        : value === 0.5
                                        ? "#3b82f6"
                                        : value === 1.5
                                        ? "#f59e0b"
                                        : "#ef4444"
                            }}
                        >
                            {worker.worker_type === "machine"
                                ? machineData
                                    ? `🚜 ${machineData.litres_supplied !== null &&
                                        machineData.litres_supplied !== undefined
                                            ? `${Number(machineData.tanks).toFixed(2)} Cans`
                                            : `${machineData.tanks} Tanks`
                                    } — Rs. ${Number(machineData.total || 0).toLocaleString()}`
                                    : "No Work"
                                : value === 1
                                ? "✅ Present"
                                : value === 0.5
                                ? "🔵 Half Day"
                                : value === 1.5
                                ? "🟠 Sunday Work"
                                : "❌ Absent"}
                                                </Typography>

                        {["plantation", "casual"].includes(worker.worker_type) && (
                            <FormControlLabel
                                sx={{ mt: 1 }}
                                label={
                                    workCategories[attendanceKey] === "casual_work"
                                        ? "Casual Work"
                                        : "Tea Plucking"
                                }
                                control={
                                    <Switch
                                        size="small"
                                        checked={workCategories[attendanceKey] === "casual_work"}
                                        disabled={
                                            !isEditing ||
                                            isFinalized ||
                                            isFuture ||
                                            value === 0
                                        }
                                        onChange={(e) =>
                                            setWorkCategory(
                                                worker,
                                                selectedDay,
                                                e.target.checked
                                                    ? "casual_work"
                                                    : "tea_plucking"
                                            )
                                        }
                                    />
                                }
                            />
                        )}

                        {worker.worker_type === "machine" ? (
                            <Stack
                                direction="row"
                                spacing={1}
                                sx={{ mt: 2 }}
                            >
                                <MobileButton
                                    color="primary"
                                    fullWidth
                                    disabled={!isEditing || isFinalized || isFuture}
                                    onClick={() => openMachineDialog(worker, date)}
                                >
                                    🚜 Enter Litres / Payment
                                </MobileButton>
                            </Stack>
                        ) : (
                            <Stack
                                direction="row"
                                spacing={1}
                                sx={{ mt: 2 }}
                            >

                                <MobileButton
                                    color="primary"
                                    fullWidth
                                    disabled={!isEditing || isFinalized}
                                    onClick={() => {

                                        if (worker.worker_type === "rubber") {

                                            const date = dayjs(
                                                `${year}-${String(month).padStart(2, "0")}-${String(selectedDay).padStart(2, "0")}`
                                            ).format("YYYY-MM-DD");

                                            openRubberDialog(
                                                worker,
                                                date
                                            );

                                        } else {

                                            setAttendanceValue(
                                                worker,
                                                selectedDay,
                                                isSunday ? 1.5 : 1
                                            );

                                        }

                                    }}
                                >
                                    Present
                                </MobileButton>

                                <MobileButton
                                    color="warning"
                                    fullWidth
                                    disabled={!isEditing || isFinalized || isSunday}
                                    onClick={() => {

                                        if (worker.worker_type === "rubber") {

                                            const date = dayjs(
                                                `${year}-${String(month).padStart(2, "0")}-${String(selectedDay).padStart(2, "0")}`
                                            ).format("YYYY-MM-DD");

                                            openRubberDialog(
                                                worker,
                                                date
                                            );

                                        } else {

                                            setAttendanceValue(
                                                worker,
                                                selectedDay,
                                                0.5
                                            );

                                        }

                                    }}
                                >
                                    Half
                                </MobileButton>

                                <MobileButton
                                    color="danger"
                                    fullWidth
                                    disabled={!isEditing || isFinalized}
                                    onClick={() =>
                                        setAttendanceValue(
                                            worker,
                                            selectedDay,
                                            0
                                        )
                                    }
                                >
                                    Absent
                                </MobileButton>

                            </Stack>
                        )}

                    </ResponsiveCard>

                );

            })}

        </ResponsiveCard>

        )}

      <Dialog
        open={rubberDialogOpen}
        onClose={() => setRubberDialogOpen(false)}
        maxWidth="sm"
        fullWidth
    >

        <DialogTitle>

            Rubber Tapper Attendance

        </DialogTitle>

        <DialogContent>

            <Stack spacing={2} sx={{ mt: 1 }}>

                <Typography>

                    <b>Worker :</b> {selectedWorker?.name}

                </Typography>

                <Typography>

                    <b>Date :</b> {selectedDate}

                </Typography>

                {dayjs(selectedDate).day() === 0 ? (

                    <FormControl fullWidth>

                        <MobileInput
                            label="Attendance"
                            value="Sunday Work (1.5 Days)"
                            InputProps={{
                                readOnly: true
                            }}
                        />

                    </FormControl>

                    ) : (

                    <FormControl fullWidth>

                        <InputLabel>Attendance</InputLabel>

                        <Select
                            value={rubberAttendance.attendance_value}
                            label="Attendance"
                            onChange={(e) => {

                                setRubberAttendance({
                                    ...rubberAttendance,
                                    attendance_value: e.target.value
                                });

                            }}
                        >

                            <MenuItem value={1}>
                                Present
                            </MenuItem>

                            <MenuItem value={0.5}>
                                Half Day
                            </MenuItem>

                        </Select>

                    </FormControl>

                    )}

                <MobileInput
                    label="Collected Liter"
                    type="number"
                    value={rubberAttendance.liter}
                    onChange={(e)=>{

                        const liter = e.target.value;

                        setRubberAttendance({

                            ...rubberAttendance,

                            liter,

                            kg: calculateKG(
                                liter,
                                rubberAttendance.drc
                            )

                        });

                    }}
                />

                <MobileInput
                    label="DRC %"
                    type="number"
                    value={rubberAttendance.drc}
                    onChange={(e)=>{

                        const drc = e.target.value;

                        setRubberAttendance({

                            ...rubberAttendance,

                            drc,

                            kg: calculateKG(
                                rubberAttendance.liter,
                                drc
                            )

                        });

                    }}
                />

                <MobileInput
                    label="KG"
                    value={rubberAttendance.kg}
                    InputProps={{
                        readOnly:true
                    }}
                />

            </Stack>

        </DialogContent>

        <DialogActions>

            <MobileButton
                color="secondary"
                fullWidth={false}
                onClick={() => setRubberDialogOpen(false)}
            >
                Cancel
            </MobileButton>

            <MobileButton
                color="primary"
                fullWidth={false}
                onClick={saveRubberAttendance}
            >
                Save
            </MobileButton>

        </DialogActions>

        </Dialog>

    {/* MACHINE LABOUR DIALOG */}

    <Dialog
        open={machineDialogOpen}
        onClose={() => setMachineDialogOpen(false)}
        maxWidth="sm"
        fullWidth
    >

        <DialogTitle>
            🚜 Machine Labour Attendance
        </DialogTitle>

        <DialogContent>

            <Stack spacing={2} sx={{ mt: 1 }}>

                <Typography>
                    <b>Worker :</b> {selectedWorker?.name}
                </Typography>

                <Typography>
                    <b>Date :</b> {selectedDate}
                </Typography>


                <MobileInput
                    label="Litres Supplied"
                    type="number"
                    value={machineAttendance.oil_cans}
                    onChange={(e) => {

                        const litres =
                            Number(e.target.value) || 0;

                        // 1 can = 1.25 litres
                        const cans = litres / 1.25;

                        // Rs. 1,000 per can
                        const rate = 1000;

                        // Total payment
                        const total = cans * rate;

                        setMachineAttendance({
                            ...machineAttendance,
                            oil_cans: e.target.value,
                            tanks: cans,
                            rate,
                            total
                        });

                    }}
                    inputProps={{
                        min: 0,
                        step: 0.01
                    }}
                />

                <MobileInput
                    label="Number of Cans"
                    value={Number(machineAttendance.tanks || 0).toFixed(2)}
                    InputProps={{
                        readOnly: true
                    }}
                />

                <MobileInput
                    label="Rate per Can"
                    value="Rs. 1,000"
                    InputProps={{
                        readOnly: true
                    }}
                />


                <Paper
                    sx={{
                        p: 2,
                        borderRadius: 2,
                        background:
                            "rgba(34,197,94,0.10)"
                    }}
                >

                    <Typography
                        variant="body2"
                        color="text.secondary"
                    >
                        Total Labour Cost
                    </Typography>

                    <Typography
                        variant="h5"
                        fontWeight={800}
                        sx={{ mt: 0.5 }}
                    >
                        Rs.{" "}
                        {Number(
                            machineAttendance.total || 0
                        ).toLocaleString()}
                    </Typography>

                </Paper>

            </Stack>

        </DialogContent>


        <DialogActions>

            <MobileButton
                color="secondary"
                fullWidth={false}
                onClick={() =>
                    setMachineDialogOpen(false)
                }
            >
                Cancel
            </MobileButton>


            <MobileButton
                color="primary"
                fullWidth={false}
                onClick={saveMachineAttendance}
            >
                Save
            </MobileButton>

        </DialogActions>

    </Dialog>

    <Dialog
        open={confirmDialogOpen}
        onClose={() => {
            setConfirmDialogOpen(false);
            setConfirmAction("");
        }}
        maxWidth="xs"
        fullWidth
    >
        <DialogTitle>
            {confirmAction === "save"
                ? "ARE YOU WANT TO SAVE THIS?"
                : confirmAction === "update"
                ? "ARE YOU WANT TO UPDATE THIS?"
                : confirmAction === "rubber"
                ? "ARE YOU WANT TO SAVE RUBBER ATTENDANCE?"
                : confirmAction === "machine"
                ? "ARE YOU WANT TO SAVE MACHINE LABOUR ATTENDANCE?"
                : "ARE YOU WANT TO FINALIZE ATTENDANCE?"}
        </DialogTitle>

        <DialogContent>
            <Typography>
                {confirmAction === "save"
                    ? "Are you sure you want to save attendance?"
                    : confirmAction === "update"
                    ? "Are you sure you want to update attendance?"
                    : confirmAction === "rubber"
                    ? "Are you sure you want to save Rubber Tapper attendance?"
                    : confirmAction === "machine"
                    ? "Are you sure you want to save Machine Labour attendance?"
                    : "Are you sure you want to finalize attendance? After finalizing, attendance will become read-only."}
            </Typography>
        </DialogContent>

        <DialogActions>
            <MobileButton
                color="secondary"
                fullWidth={false}
                onClick={() => {
                    setConfirmDialogOpen(false);
                    setConfirmAction("");
                }}
            >
                NO
            </MobileButton>

            <MobileButton
                color="primary"
                fullWidth={false}
                onClick={handleConfirmAction}
            >
                YES
            </MobileButton>
        </DialogActions>
    </Dialog>

    <Snackbar
    open={notification.open}
    autoHideDuration={4000}
    onClose={() =>
        setNotification((prev) => ({ ...prev, open: false }))
    }
    anchorOrigin={{ vertical: "top", horizontal: "right" }}
>
    <Alert
        onClose={() =>
            setNotification((prev) => ({ ...prev, open: false }))
        }
        severity={notification.severity}
        variant="filled"
        sx={{ width: "100%" }}
    >
        {notification.message}
    </Alert>
</Snackbar>

    </MobilePage>
  );

}