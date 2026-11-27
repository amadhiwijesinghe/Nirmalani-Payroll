import { useEffect, useState } from "react";
import axios from "axios";

import MobilePage from "../components/mobile/MobilePage";
import MobileHeader from "../components/mobile/MobileHeader";
import ResponsiveCard from "../components/mobile/ResponsiveCard";
import DashboardStatCard from "../components/mobile/DashboardStatCard";
import MobileInput from "../components/mobile/MobileInput";
import MobileButton from "../components/mobile/MobileButton";

import {
  Box,
  Typography,
  Table,
  TableHead,
  TableBody,
  TableRow,
  TableCell,
  IconButton,
  TextField,
} from "@mui/material";

import DeleteIcon from "@mui/icons-material/Delete";
import EditIcon from "@mui/icons-material/Edit";

const API =
  process.env.REACT_APP_API_URL || "https://nirmalani-payroll-production.up.railway.app";

export default function MachineLabours({ plantation }) {

  const [workers, setWorkers] = useState([]);
  const [name, setName] = useState("");
  const [loading, setLoading] = useState(false);

  const [editingWorker, setEditingWorker] = useState(null);
  const [editName, setEditName] = useState("");
  const [attendanceData, setAttendanceData] = useState([]);
  const [attendanceLoading, setAttendanceLoading] = useState(false);

  const today = new Date();

  const [attendanceMonth, setAttendanceMonth] = useState(
    `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}`
  );

  const [editingAttendance, setEditingAttendance] = useState(null);
  const [editLitres, setEditLitres] = useState("");


  // =========================
  // LOAD WORKERS
  // =========================

  const loadWorkers = async () => {

    try {

      setLoading(true);

      const res = await axios.get(
        `${API}/machine-labours?plantation=${plantation}`
      );

      setWorkers(res.data || []);

    } catch (error) {

      console.error(
        "Machine Labour Load Error:",
        error.response?.data || error
      );

    } finally {

      setLoading(false);

    }

  };


  useEffect(() => {

    loadWorkers();

  }, [plantation]);

  useEffect(() => {
    loadAttendance();
  }, [plantation, attendanceMonth]);

  // =========================
// LOAD MACHINE LABOUR PAYMENT RECORDS
// =========================

const loadAttendance = async () => {
  try {
    setAttendanceLoading(true);

    const [year, month] = attendanceMonth.split("-");

    const res = await axios.get(
      `${API}/machine-labour-attendance`,
      {
        params: {
          month,
          year,
          plantation
        }
      }
    );

    setAttendanceData(res.data || []);

  } catch (error) {
    console.error(
      "Machine Labour Attendance Load Error:",
      error.response?.data || error
    );

    alert("Failed to load Machine Labour payment records.");

  } finally {
    setAttendanceLoading(false);
  }
};

// =========================
// EDIT MACHINE LABOUR PAYMENT
// =========================

const startEditAttendance = (record) => {

  // Older records may not have litres_supplied.
  if (record.litres_supplied == null) {
    alert(
      "This is an older payment record without litres information. It cannot be edited using the current litres calculation."
    );
    return;
  }

  setEditingAttendance(record.id);
  setEditLitres(String(record.litres_supplied));

};

const cancelEditAttendance = () => {
  setEditingAttendance(null);
  setEditLitres("");
};

const updateAttendance = async (id) => {

  const litres = Number(editLitres);

  if (!Number.isFinite(litres) || litres <= 0) {
    alert("Please enter a valid litres amount.");
    return;
  }

  try {

    await axios.put(
      `${API}/machine-labour-attendance/${id}`,
      {
        litres_supplied: litres
      }
    );

    alert("Payment record updated successfully.");

    cancelEditAttendance();
    loadAttendance();

  } catch (error) {

    console.error(
      "Machine Labour Payment Update Error:",
      error.response?.data || error
    );

    alert("Failed to update payment record.");

  }

};


// =========================
// DELETE MACHINE LABOUR PAYMENT
// =========================

const deleteAttendance = async (id) => {

  const confirmDelete = window.confirm(
    "Are you sure you want to delete this payment record?"
  );

  if (!confirmDelete) return;

  try {

    await axios.delete(
      `${API}/machine-labour-attendance/${id}`
    );

    alert("Payment record deleted successfully.");

    loadAttendance();

  } catch (error) {

    console.error(
      "Machine Labour Payment Delete Error:",
      error.response?.data || error
    );

    alert("Failed to delete payment record.");

  }

};

  // =========================
  // ADD WORKER
  // =========================

  const addWorker = async () => {

    if (!name.trim()) {

      alert("Please enter the worker name.");

      return;

    }

    try {

      await axios.post(
        `${API}/machine-labours`,
        {
          name: name.trim(),
          plantation
        }
      );

      setName("");

      loadWorkers();

    } catch (error) {

      console.error(
        "Machine Labour Add Error:",
        error.response?.data || error
      );

      alert("Failed to add Machine Labour worker.");

    }

  };

  const startEditWorker = (worker) => {
  setEditingWorker(worker.id);
  setEditName(worker.name);
};

const cancelEditWorker = () => {
  setEditingWorker(null);
  setEditName("");
};

const updateWorker = async (id) => {
  if (!editName.trim()) {
    alert("Please enter the worker name.");
    return;
  }

  try {
    await axios.put(`${API}/machine-labours/${id}`, {
      name: editName.trim()
    });

    alert("Worker updated successfully.");
    cancelEditWorker();
    loadWorkers();
  } catch (error) {
    console.error("Machine Labour Update Error:", error.response?.data || error);
    alert("Failed to update worker.");
  }
};


  // =========================
  // DELETE WORKER
  // =========================

  const deleteWorker = async (id) => {

    const confirmDelete =
      window.confirm(
        "Are you sure you want to delete this Machine Labour worker?"
      );

    if (!confirmDelete) return;

    try {

      await axios.delete(
        `${API}/machine-labours/${id}`
      );

      loadWorkers();

    } catch (error) {

      console.error(
        "Machine Labour Delete Error:",
        error.response?.data || error
      );

      alert("Failed to delete worker.");

    }

  };

  // =========================
// MACHINE LABOUR SUMMARY
// =========================

const totalLitres = attendanceData.reduce(
  (sum, record) => sum + Number(record.litres_supplied || 0),
  0
);

const totalCans = attendanceData.reduce(
  (sum, record) => sum + Number(record.oil_cans || 0),
  0
);

const totalPayment = attendanceData.reduce(
  (sum, record) => sum + Number(record.total || 0),
  0
);

// =========================
// CASH DENOMINATION SUMMARY
// =========================

const cashDenominations = [5000, 1000, 500, 100, 50, 20, 10];

let remainingAmount = Math.round(totalPayment);

const cashSummary = cashDenominations.map((denomination) => {

  const noteCount = Math.floor(
    remainingAmount / denomination
  );

  remainingAmount = remainingAmount % denomination;

  return {
    denomination,
    noteCount,
    amount: noteCount * denomination
  };

});

return (

  <MobilePage>

    {/* HEADER */}

    <MobileHeader
      title="🚜 Machine Labour"
      subtitle="Machine labour management"
    />

    {/* ADD WORKER */}

    <ResponsiveCard>

      <Typography
        sx={{
          color: "#fff",
          fontWeight: 700,
          mb: 2
        }}
      >
        ➕ Add Machine Labour Worker
      </Typography>

      <Box
        sx={{
          display: "flex",
          gap: 2,
          flexWrap: "wrap",
          alignItems: "center"
        }}
      >

        <MobileInput
          label="Machine Labour Name"
          value={name}
          onChange={(e) =>
            setName(e.target.value)
          }
          sx={{
            flex: 1,
            minWidth: {
              xs: "100%",
              sm: 300
            }
          }}
        />

        <MobileButton
          fullWidth={false}
          onClick={addWorker}
        >
          Add Worker
        </MobileButton>

      </Box>

        </ResponsiveCard>

    {/* WORKER LIST */}

    <ResponsiveCard>

      <Typography
        variant="h6"
        fontWeight={700}
        sx={{
          color: "#fff",
          mb: 2
        }}
      >
        🚜 Machine Labour Workers
      </Typography>


      {loading ? (

        <Typography color="text.secondary">
          Loading...
        </Typography>

      ) : workers.length === 0 ? (

        <Typography color="text.secondary">
          No Machine Labour workers added yet.
        </Typography>

      ) : (

        <Box sx={{ overflowX: "auto" }}>

          <Table>

            <TableHead>

              <TableRow>

                <TableCell>
                  #
                </TableCell>

                <TableCell>
                  Name
                </TableCell>

                <TableCell align="right">
                  Action
                </TableCell>

              </TableRow>

            </TableHead>


            <TableBody>

              {workers.map((worker, index) => (

                <TableRow
                  key={worker.id}
                >

                  <TableCell>
                    {index + 1}
                  </TableCell>

                  <TableCell>
                    {editingWorker === worker.id ? (
                      <MobileInput
                        label="Worker Name"
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                      />
                    ) : (
                      worker.name
                    )}
                  </TableCell>

                  <TableCell align="right">
                    {editingWorker === worker.id ? (
                      <>
                        <MobileButton
                          fullWidth={false}
                          onClick={() => updateWorker(worker.id)}
                        >
                          Save
                        </MobileButton>

                        <MobileButton
                          fullWidth={false}
                          onClick={cancelEditWorker}
                        >
                          Cancel
                        </MobileButton>
                      </>
                    ) : (
                      <>
                        <IconButton
                          color="primary"
                          onClick={() => startEditWorker(worker)}
                        >
                          <EditIcon />
                        </IconButton>

                        <IconButton
                          color="error"
                          onClick={() => deleteWorker(worker.id)}
                        >
                          <DeleteIcon />
                        </IconButton>
                      </>
                    )}
                  </TableCell>

                </TableRow>

              ))}

            </TableBody>

          </Table>

        </Box>

      )}

    </ResponsiveCard>

{/* MACHINE LABOUR SUMMARY */}
<Box
  sx={{
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(250px, 1fr))",
    gap: 3,
    mb: 3
  }}
>
  <DashboardStatCard
    title="🥛 Total Litres"
    value={`${totalLitres.toFixed(2)} L`}
    color="#3b82f6"
  />

  <DashboardStatCard
    title="🛢️ Total Cans"
    value={totalCans.toFixed(2)}
    color="#22c55e"
  />

  <DashboardStatCard
    title="💰 Total Payment"
    value={`Rs. ${totalPayment.toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    })}`}
    color="#f59e0b"
  />
</Box>

{/* MACHINE LABOUR CASH SUMMARY */}
<ResponsiveCard>
  <Typography
    sx={{ color: "#fff", fontWeight: 800, fontSize: 18, mb: 2 }}
  >
    💵 Cash Notes Summary
  </Typography>

  <Typography
    sx={{ color: "#22c55e", fontWeight: 800, fontSize: 20, mb: 2 }}
  >
    Total Cash: Rs. {Math.round(totalPayment).toLocaleString("en-US")}
  </Typography>

  {cashSummary.map((item) => {
    if (item.noteCount === 0) return null;

    return (
      <Box
        key={item.denomination}
        sx={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          p: 1.2,
          mb: 1,
          borderRadius: 2,
          background: "rgba(255,255,255,0.06)"
        }}
      >
        <Typography sx={{ color: "#fff", fontWeight: 600 }}>
          Rs. {item.denomination.toLocaleString("en-US")}
        </Typography>

        <Typography sx={{ fontWeight: 800, color: "#fbbf24" }}>
          × {item.noteCount}
        </Typography>

        <Typography sx={{ color: "#fff", fontWeight: 600 }}>
          Rs. {item.amount.toLocaleString("en-US")}
        </Typography>
      </Box>
    );
  })}

  {remainingAmount > 0 && (
    <Box
      sx={{
        display: "flex",
        justifyContent: "space-between",
        alignItems: "center",
        p: 1.2,
        mb: 1,
        borderRadius: 2,
        background: "rgba(255,255,255,0.06)"
      }}
    >
      <Typography sx={{ color: "#fff", fontWeight: 600 }}>
        Remaining Amount
      </Typography>

      <Typography sx={{ color: "#fbbf24", fontWeight: 800 }}>
        Rs. {remainingAmount.toFixed(2)}
      </Typography>
    </Box>
  )}
</ResponsiveCard>

        {/* MACHINE LABOUR PAYMENT RECORDS */}

    <ResponsiveCard>

      <Typography
        variant="h6"
        fontWeight={700}
        sx={{
          color: "#fff",
          mb: 2
        }}
      >
        💰 Machine Labour Payment Records
      </Typography>

      {/* MONTH FILTER */}

      <TextField
        type="month"
        label="Select Month"
        value={attendanceMonth}
        onChange={(e) => setAttendanceMonth(e.target.value)}
        InputLabelProps={{ shrink: true }}
        sx={{
          mb: 2,
          maxWidth: 250,
          input: { color: "#fff" },
          label: { color: "#fff" }
        }}
      />

      {attendanceLoading ? (

        <Typography color="text.secondary">
          Loading payment records...
        </Typography>

      ) : attendanceData.length === 0 ? (

        <Typography color="text.secondary">
          No Machine Labour payment records found for this month.
        </Typography>

      ) : (

        <Box sx={{ overflowX: "auto" }}>

          <Table>

            <TableHead>
              <TableRow>
                <TableCell>#</TableCell>
                <TableCell>Date</TableCell>
                <TableCell>Worker</TableCell>
                <TableCell align="right">Litres</TableCell>
                <TableCell align="right">Cans</TableCell>
                <TableCell align="right">Payment (Rs.)</TableCell>
                <TableCell align="center">Actions</TableCell>
              </TableRow>
            </TableHead>

            <TableBody>

              {attendanceData.map((record, index) => (

                <TableRow key={record.id}>

                  <TableCell>
                    {index + 1}
                  </TableCell>

                  <TableCell>
                    {record.attendance_date
                      ? new Date(record.attendance_date).toLocaleDateString("en-GB")
                      : "-"}
                  </TableCell>

                  <TableCell>
                    {record.name}
                  </TableCell>

                  <TableCell align="right">
                    {record.litres_supplied != null
                      ? Number(record.litres_supplied).toFixed(2)
                      : "-"}
                  </TableCell>

                  <TableCell align="right">
                    {record.oil_cans != null
                      ? Number(record.oil_cans).toFixed(2)
                      : "-"}
                  </TableCell>

                  <TableCell align="right">
                    {Number(record.total || 0).toLocaleString("en-US", {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2
                    })}
                  </TableCell>

                  <TableCell align="center">

                    {editingAttendance === record.id ? (

                      <Box sx={{ display: "flex", gap: 1, alignItems: "center" }}>

                        <TextField
                          type="number"
                          size="small"
                          label="Litres"
                          value={editLitres}
                          onChange={(e) => setEditLitres(e.target.value)}
                          inputProps={{ min: 0.01, step: 0.01 }}
                          sx={{ width: 110 }}
                        />

                        <MobileButton
                          fullWidth={false}
                          onClick={() => updateAttendance(record.id)}
                        >
                          Save
                        </MobileButton>

                        <MobileButton
                          fullWidth={false}
                          onClick={cancelEditAttendance}
                        >
                          Cancel
                        </MobileButton>

                      </Box>

                    ) : (

                      <>

                        <IconButton
                          color="primary"
                          disabled={record.litres_supplied == null}
                          title={
                            record.litres_supplied == null
                              ? "Older record cannot be edited using the litres formula"
                              : "Edit payment"
                          }
                          onClick={() => startEditAttendance(record)}
                        >
                          <EditIcon />
                        </IconButton>

                        <IconButton
                          color="error"
                          onClick={() => deleteAttendance(record.id)}
                        >
                          <DeleteIcon />
                        </IconButton>

                      </>

                    )}

                  </TableCell>

                </TableRow>

              ))}

            </TableBody>

          </Table>

        </Box>

      )}

    </ResponsiveCard>

  </MobilePage>

);

}