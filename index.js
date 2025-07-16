const express = require("express");
const cors = require("cors");
require("dotenv").config();
const jwt = require("jsonwebtoken");
const { MongoClient, ServerApiVersion, ObjectId } = require("mongodb");
const app = express();
const stripe = require("stripe")(process.env.STRIPE_SECRET_KEY);
const port = process.env.PORT || 3000;

//middleware
app.use(cors());
app.use(express.json());

app.get("/", (req, res) => {
  res.send("Hello World!");
});

const uri = `mongodb+srv://${process.env.DB_USER}:${process.env.DB_PASS}@cluster0.8lttcwc.mongodb.net/${process.env.DB_NAME}?retryWrites=true&w=majority&appName=Cluster0`;

// Create a MongoClient with a MongoClientOptions object to set the Stable API version
const client = new MongoClient(uri, {
  serverApi: {
    version: ServerApiVersion.v1,
    strict: true,
    deprecationErrors: true,
  },
});

async function run() {
  try {
    // Connect the client to the server	(optional starting in v4.7)

    const db = client.db("MediCamp");
    const campsCollection = db.collection("AllCamp");

    const participantCollection = client
      .db("MediCamp")
      .collection("participants");

    const usersCollection = client.db("MediCamp").collection("users");
    const feedbackCollection = client
      .db("MediCamp")
      .collection("feedBackCollection");

    //custom middleware for jwt

    const verifyJWT = (req, res, next) => {
      const authHeader = req.headers.authorization;

      if (!authHeader) return res.status(401).send({ message: "unauthorized" });

      const token = authHeader.split(" ")[1];

      jwt.verify(token, process.env.JWT_SECRET, (err, decoded) => {
        if (err) return res.status(403).send({ message: "forbidden" });

        req.decoded = decoded;
        next();
      });
    };

    const verifyAdmin = async (req, res, next) => {
      const email = req.decoded.email;
      const query = { email };
      const user = await usersCollection.findOne(query);
      if (!user || user.role !== "admin") {
        return res.status(403).send({ message: "forbidden access" });
      }
      next();
    };
    //get popular camp data
    app.get("/popular-camps", async (req, res) => {
      try {
        const result = await campsCollection
          .find()
          .sort({ participantCount: -1 }) // Sort by participantCount descending
          .limit(6) // Limit to 6 camps
          .toArray();
        res.send(result);
      } catch (error) {
        res.status(500).send({ message: "Failed to load camps", error });
      }
    });

    app.get("/available-camps", async (req, res) => {
      try {
        const result = await campsCollection.find().toArray();

        res.send(result);
      } catch (error) {
        console.error("Failed to fetch available camps:", error);
        res
          .status(500)
          .send({ message: "Failed to load available camps", error });
      }
    });

    app.get("/camps/:id", verifyJWT, async (req, res) => {
      try {
        const campId = req.params.id;
        const camp = await campsCollection.findOne({
          _id: new ObjectId(campId),
        });
        if (!camp) return res.status(404).send({ message: "Camp not found" });
        res.send(camp);
      } catch (error) {
        console.error(error);
        res.status(500).send({ message: "Server error" });
      }
    });

    //get role
    app.get("/users/:email", verifyJWT, async (req, res) => {
      const email = req.params.email;
      const user = await usersCollection.findOne({ email });
      res.send(user || {});
    });

    //for dashboard
    // Organizer Stats Route
    app.get(
      "/admin-dashboard-stats",
      verifyJWT,
      verifyAdmin,
      async (req, res) => {
        try {
          const totalCamps = await campsCollection.countDocuments();

          // Count only paid participants
          const totalParticipants = await participantCollection.countDocuments({
            paymentStatus: "paid",
          });

          // Sum revenue only from paid participants
          const totalRevenueAgg = await participantCollection
            .aggregate([
              { $match: { paymentStatus: "paid" } },
              { $group: { _id: null, total: { $sum: "$campFee" } } },
            ])
            .toArray();

          res.send({
            totalCamps,
            totalParticipants,
            totalRevenue: totalRevenueAgg[0]?.total || 0,
          });
        } catch (error) {
          res.status(500).send({ message: "Failed to fetch stats", error });
        }
      }
    );

    // User Stats Route
    app.get("/user-dashboard-stats", verifyJWT, async (req, res) => {
      const email = req.query.email;

      try {
        const userCamps = await participantCollection
          .find({ participantEmail: email })
          .toArray();

        // Only include paid registrations
        const paidCamps = userCamps.filter(
          (camp) => camp.paymentStatus === "paid"
        );

        // Total amount paid
        const totalPayments = paidCamps.reduce(
          (sum, c) => sum + (c.campFee || 0),
          0
        );

        // Sort by date (if date field exists) to get upcoming camp
        const sortedCamps = paidCamps.sort(
          (a, b) => new Date(a.date) - new Date(b.date)
        );

        const upcomingCamp = sortedCamps[0]?.campName || "None";

        res.send({
          totalRegistered: paidCamps.length,
          totalPayments,
          upcomingCamp,
        });
      } catch (error) {
        console.error("Error fetching user dashboard stats:", error);
        res.status(500).send({ message: "Internal server error" });
      }
    });

    //get total camp by admin

    app.get(
      "/organizer-camps/:email",
      verifyJWT,
      verifyAdmin,
      async (req, res) => {
        const result = await campsCollection
          .find({ email: req.params.email })
          .toArray();
        res.send(result);
      }
    );

    // Get all registered camps for organizer's camps
    app.get("/participant", verifyJWT, async (req, res) => {
      try {
        const result = await participantCollection.find().toArray();
        res.send(result);
      } catch (err) {
        res
          .status(500)
          .send({ message: "Failed to fetch registered camps", error: err });
      }
    });

    // Get registered camps by a specific participant
    app.get("/participant/registered/:email", async (req, res) => {
      const email = req.params.email;
      try {
        const registered = await participantCollection
          .find({
            participantEmail: email,
          })
          .toArray();
        res.send(registered);
      } catch (error) {
        console.error("Failed to fetch analytics data:", error);
        res.status(500).send({ error: "Server error" });
      }
    });

    //get specific person info
    app.get("/participant/profile/:email", async (req, res) => {
      const email = req.params.email;
      const user = await usersCollection.findOne({ email });
      res.send(user);
    });

    // Get all registered camps for a participant
    app.get("/registrations/:email", async (req, res) => {
      const email = req.params.email;
      const result = await participantCollection
        .find({
          participantEmail: email,
        })
        .toArray();
      res.send(result);
    });
    //get certain camp info
    app.get("/registration/:id", async (req, res) => {
      const id = req.params.id;
      const result = await participantCollection.findOne({
        _id: new ObjectId(id),
      });
      res.send(result);
    });

    //get feedback
    app.get("/feedbacks", async (req, res) => {
      try {
        const result = await feedbackCollection.find().toArray();
        res.send(result);
      } catch (err) {
        console.error("Error fetching feedbacks:", err);
        res.status(500).send({ error: "Failed to fetch feedbacks" });
      }
    });

    app.get("/users", async (req, res) => {
      const email = req.query.email;
      const user = await usersCollection.findOne({ email });
      res.send(user);
    });

    // POST /jwt
    app.post("/jwt", (req, res) => {
      const user = req.body; // expects: { email }
      const token = jwt.sign(user, process.env.JWT_SECRET, {
        expiresIn: "7d",
      });
      res.send({ token });
    });

    app.post("/create-payment-intent", async (req, res) => {
      const { amount } = req.body; // in cents
      try {
        const paymentIntent = await stripe.paymentIntents.create({
          amount,
          currency: "usd",
        });
        res.send({ clientSecret: paymentIntent.client_secret });
      } catch (error) {
        res.status(500).send({ error: error.message });
      }
    });

    app.post("/participants", async (req, res) => {
      try {
        const participant = req.body;

        // Optionally, validate data here before inserting

        const result = await participantCollection.insertOne(participant);
        res.send({ success: true, insertedId: result.insertedId });
      } catch (error) {
        console.error(error);
        res.status(500).send({ message: "Failed to register participant" });
      }
    });

    app.post("/camps", async (req, res) => {
      try {
        const camp = req.body;

        // Ensure participantCount starts at 0

        const result = await campsCollection.insertOne(camp);

        res.send({ success: true, insertedId: result.insertedId });
      } catch (error) {
        console.error("Failed to add camp:", error);
        res.status(500).send({ success: false, message: "Server error" });
      }
    });

    //feedback-collection

    app.post("/feedbacks", async (req, res) => {
      try {
        const feedback = req.body;
        const result = await feedbackCollection.insertOne(feedback);
        res.send({ insertedId: result.insertedId });
      } catch (error) {
        res.status(500).send({ error: "Failed to save feedback" });
      }
    });

    //update campinfo after succesfully paid
    app.put("/registrations/:id", async (req, res) => {
      const id = req.params.id;
      const { transactionId } = req.body;

      const result = await participantCollection.updateOne(
        { _id: new ObjectId(id) },
        {
          $set: {
            paymentStatus: "paid",
            transactionId: transactionId, // will add this field to the document
            confirmationStatus: "confirmed", // match your document's field name
          },
        }
      );

      res.send(result);
    });

    app.put("/participant/profile/:email", async (req, res) => {
      const email = req.params.email;
      const { name, image, contact } = req.body;

      const result = await usersCollection.updateOne(
        { email },
        {
          $set: {
            name,
            image,
            contact,
          },
        }
      );

      res.send(result);
    });

    //update user info
    app.put("/participant/profile/:email", async (req, res) => {
      const email = req.params.email;
      const { name, image, contact } = req.body;

      const result = await usersCollection.updateOne(
        { email },
        {
          $set: {
            name,
            image,
            contact,
          },
        }
      );

      res.send(result);
    });

    // PUT: Update confirmation status
    app.put(
      "/participant/confirm/:id",
      verifyJWT,
      verifyAdmin,
      async (req, res) => {
        const id = req.params.id;
        const result = await participantCollection.updateOne(
          { _id: new ObjectId(id) },
          { $set: { confirmationStatus: "confirmed" } }
        );
        res.send(result);
      }
    );

    //save user on DB

    app.put("/users/:email", async (req, res) => {
      const email = req.params.email;
      const {
        displayName, // from frontend: firstName + lastName combined
        photoURL,
        contact,
        organization,
        specialty,
        bio,
        role, // frontend sends this as "admin", but we ignore it here to preserve existing
      } = req.body;

      const query = { email };

      try {
        const existingUser = await usersCollection.findOne(query);

        if (existingUser) {
          // Build the update document without touching the role
          const updateDoc = {
            $set: {
              name: displayName || existingUser.name,
              photoURL: photoURL || existingUser.photoURL,
              contact: contact || existingUser.contact,
              organization: organization || existingUser.organization,
              specialty: specialty || existingUser.specialty,
              bio: bio || existingUser.bio,
              // NO role here to preserve it
            },
          };

          const result = await usersCollection.updateOne(query, updateDoc);
          return res.send(result);
        } else {
          // Insert new user with default role 'user' (or whatever your logic is)
          const newUser = {
            name: displayName || null,
            email,
            photoURL: photoURL || null,
            contact: contact || null,
            organization: organization || null,
            specialty: specialty || null,
            bio: bio || null,
            role: "user", // default role for new users
          };

          const result = await usersCollection.insertOne(newUser);
          return res.send(result);
        }
      } catch (error) {
        console.error("Error updating or inserting user:", error);
        return res.status(500).send({ error: "Internal server error" });
      }
    });

    //admin profile update api
    app.put("/users/:email", verifyJWT, verifyAdmin, async (req, res) => {
      const email = req.params.email;
      const user = req.body;

      const query = { email };
      const updateDoc = {
        $set: {
          name: user.name,
          photoURL: user.photoURL,
          contact: user.contact,
          role: user.role || "user",
        },
      };

      const options = { upsert: true };
      const result = await usersCollection.updateOne(query, updateDoc, options);
      res.send(result);
    });

    //Update a specific camp
    app.put("/update-camp/:id", async (req, res) => {
      const campId = req.params.id;
      const updatedCamp = req.body;

      delete updatedCamp._id;

      try {
        const result = await campsCollection.updateOne(
          { _id: new ObjectId(campId) },
          { $set: updatedCamp }
        );
        res.send(result);
      } catch (err) {
        console.error("Failed to update camp:", err);
        res.status(500).send({ error: "Failed to update camp" });
      }
    });

    app.patch("/camps/increment/:id", async (req, res) => {
      try {
        const campId = req.params.id;

        const result = await campsCollection.updateOne(
          { _id: new ObjectId(campId) },
          { $inc: { participantCount: 1 } }
        );

        if (result.modifiedCount === 0) {
          return res
            .status(404)
            .send({ message: "Camp not found or count not updated" });
        }

        res.send({ success: true });
      } catch (error) {
        console.error(error);
        res
          .status(500)
          .send({ message: "Failed to increment participant count" });
      }
    });

    // Delete a camp
    app.delete("/delete-camp/:campId", async (req, res) => {
      const campId = req.params.campId;
      const result = await campsCollection.deleteOne({
        _id: new ObjectId(campId),
      });
      res.send(result);
    });

    app.delete("/participant/cancel/:id", async (req, res) => {
      const id = req.params.id;

      // Step 1: Find the participant by ID
      const participant = await participantCollection.findOne({
        _id: new ObjectId(id),
      });

      if (!participant) {
        return res.status(404).send({ error: "Participant not found" });
      }

      // Step 2: Delete the participant
      const deleteResult = await participantCollection.deleteOne({
        _id: new ObjectId(id),
      });
      const campId = participant.campId;

      // Step 3: Decrease participant count in the related camp
      const updateResult = await campsCollection.updateOne(
        { _id: new ObjectId(campId) },
        { $inc: { participantCount: -1 } }
      );

      res.send({
        deleteResult,
        updateResult,
      });
    });

    await client.connect();
    // Send a ping to confirm a successful connection
    await client.db("admin").command({ ping: 1 });
    console.log(
      "Pinged your deployment. You successfully connected to MongoDB!"
    );
  } finally {
    // Ensures that the client will close when you finish/error
    //await client.close();
  }
}
run().catch(console.dir);

app.listen(port, () => {
  console.log(`Example app listening on port ${port}`);
});
